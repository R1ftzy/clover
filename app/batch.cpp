#include "batch.hpp"

#include <algorithm>
#include <atomic>
#include <cmath>
#include <limits>
#include <stdexcept>
#include <thread>

#include "civ/world.hpp"
#include "config_json.hpp"

using nlohmann::json;
using namespace civ;

namespace {
struct Outcome {
    std::array<double, kMetrics> lastYear{};  // mean of the last 12 monthly rows
    double totalBirths = 0, totalDeaths = 0, totalHungerDeaths = 0;
    bool extinct = false;
    std::uint64_t hash = 0;
    std::string audit;
};

Outcome outcome(const World& w) {
    Outcome o;
    o.extinct = w.living.empty();
    // These counters reset when a completed month enters history.
    o.totalBirths = w.monthBirths;
    o.totalDeaths = w.monthDeaths;
    o.totalHungerDeaths = w.monthHungerDeaths;
    const size_t n = w.history.size(), first = n > 12 ? n - 12 : 0;
    for (int m = 0; m < kMetrics; ++m) {
        double sum = 0;
        int count = 0;
        for (size_t i = first; i < n; ++i)
            if (!std::isnan(w.history[i].value[m])) { sum += w.history[i].value[m]; ++count; }
        o.lastYear[m] = count ? sum / count : std::numeric_limits<double>::quiet_NaN();
    }
    for (const MetricRow& r : w.history) {
        o.totalBirths += r.value[Births];
        o.totalDeaths += r.value[Deaths];
        o.totalHungerDeaths += r.value[HungerDeaths];
    }
    o.hash = w.hash();
    o.audit = w.audit();
    return o;
}

json toJson(const Summary& s) {
    return {{"n", s.n}, {"mean", s.mean}, {"median", s.median}, {"sd", s.sd}, {"min", s.min}, {"max", s.max}};
}
}  // namespace

namespace {
std::vector<std::vector<Outcome>> runAll(const std::vector<ExperimentConfig>& jobs, int threads) {
    std::vector<std::vector<Outcome>> results(jobs.size());  // [job][world], so thread order does not matter
    std::atomic<size_t> next{0};
    auto work = [&] {
        for (size_t i; (i = next++) < jobs.size();) {
            Simulation sim(jobs[i]);
            for (int d = 0; d < jobs[i].days; ++d) sim.step();
            for (const World& w : sim.worlds) results[i].push_back(outcome(w));
        }
    };
    std::vector<std::thread> pool;
    for (int t = 0; t < std::clamp(threads, 1, static_cast<int>(jobs.size())); ++t) pool.emplace_back(work);
    for (std::thread& t : pool) t.join();
    return results;
}

void addSeeds(std::vector<ExperimentConfig>& jobs, const ExperimentConfig& c, int runs) {
    for (int i = 0; i < runs; ++i) {
        jobs.push_back(c);
        jobs.back().seed += static_cast<std::uint64_t>(i);
    }
}
}  // namespace

json runBatch(const ExperimentConfig& config, int runs, int threads) {
    if (runs < 1 || runs > 100'000) throw std::invalid_argument("runs must be 1 to 100000");
    std::vector<ExperimentConfig> jobs;
    addSeeds(jobs, config, runs);
    const auto results = runAll(jobs, threads);

    json out = {{"config", configToJson(config)}, {"runs", runs}, {"metrics", metricInfoJson()}, {"worlds", json::array()}};
    for (size_t w = 0; w < config.worlds.size(); ++w) {
        json world = {{"name", config.worlds[w].name}, {"perSeed", json::array()}, {"lastYear", json::object()}};
        auto column = [&](auto&& get) {
            std::vector<double> v;
            for (const auto& run : results) v.push_back(get(run[w]));
            return toJson(summarize(v));
        };
        for (int m = 0; m < kMetrics; ++m)
            world["lastYear"][metricInfo()[m].key] = column([m](const Outcome& o) { return o.lastYear[m]; });
        world["wholeRun"] = {{"births", column([](const Outcome& o) { return o.totalBirths; })},
                             {"deaths", column([](const Outcome& o) { return o.totalDeaths; })},
                             {"hunger_deaths", column([](const Outcome& o) { return o.totalHungerDeaths; })}};
        int extinct = 0;
        for (int i = 0; i < runs; ++i) {
            const Outcome& o = results[i][w];
            extinct += o.extinct;
            json row = {{"seed", config.seed + static_cast<std::uint64_t>(i)}, {"hash", std::to_string(o.hash)}, {"audit", o.audit}};
            for (int m = 0; m < kMetrics; ++m) row[metricInfo()[m].key] = o.lastYear[m];
            row["hunger_deaths_total"] = o.totalHungerDeaths;
            world["perSeed"].push_back(row);
        }
        world["extinctRuns"] = extinct;
        out["worlds"].push_back(world);
    }
    return out;
}

json runSensitivity(const ExperimentConfig& config, int runs, int threads, double step, const std::string& only) {
    if (runs < 1 || runs > 10'000) throw std::invalid_argument("runs must be 1 to 10000");
    if (step <= 0 || step >= 1) throw std::invalid_argument("the step must be between 0 and 1");
    const json base = configToJson(config);
    struct Case { std::string name; double factor; };
    std::vector<Case> cases{{"(base)", 1}};
    std::vector<ExperimentConfig> jobs;
    json skipped = json::array();
    addSeeds(jobs, config, runs);

    // "params.x" changes both worlds. "rules.x" changes each world that uses the rule.
    auto scale = [](json& value, double factor) {
        value = value.is_number_integer() ? json(static_cast<std::int64_t>(std::llround(value.get<double>() * factor)))
                                          : json(value.get<double>() * factor);
    };
    auto add = [&](const std::string& name, auto&& change) {
        if (!only.empty() && name != only) return;
        for (double factor : {1 - step, 1 + step}) {
            json j = base;
            change(j, factor);
            if (j == base) continue;  // zero, or a small whole number that did not move
            try {
                addSeeds(jobs, configFromJson(j), runs);
                cases.push_back({name, factor});
            } catch (const std::invalid_argument& e) {
                skipped.push_back({{"name", name}, {"factor", factor}, {"reason", e.what()}});
            }
        }
    };
    for (const auto& [key, value] : base["params"].items()) {
        const std::string k = key;
        if (value.is_number() && k != "population") add("params." + k, [&](json& j, double f) { scale(j["params"][k], f); });
        if (k == "productivity")
            for (int r = 0; r < kResources; ++r)
                add("params.productivity." + std::string(kResourceNames[r]), [&](json& j, double f) { scale(j["params"][k][r], f); });
    }
    for (const auto& [key, value] : base["worlds"][0].items()) {
        const std::string k = key;
        if (value.is_number()) add("rules." + k, [&](json& j, double f) { for (json& w : j["worlds"]) scale(w[k], f); });
    }
    if (cases.size() == 1) throw std::invalid_argument("no setting to change with the name '" + only + "'");

    const auto results = runAll(jobs, threads);
    json out = {{"config", base}, {"runs", runs}, {"step", step}, {"skipped", skipped}, {"cases", json::array()}};
    for (size_t c = 0; c < cases.size(); ++c) {
        json row = {{"name", cases[c].name}, {"factor", cases[c].factor}, {"worlds", json::array()}};
        for (size_t w = 0; w < config.worlds.size(); ++w) {
            json world = {{"name", config.worlds[w].name}};
            int extinct = 0, bad = 0;
            for (int m = 0; m < kMetrics; ++m) {
                std::vector<double> v;
                for (int i = 0; i < runs; ++i) v.push_back(results[c * runs + i][w].lastYear[m]);
                world[metricInfo()[m].key] = toJson(summarize(v));
            }
            for (int i = 0; i < runs; ++i) {
                const Outcome& o = results[c * runs + i][w];
                extinct += o.extinct;
                bad += !o.audit.empty();
            }
            world["extinctRuns"] = extinct;
            world["auditFailures"] = bad;
            row["worlds"].push_back(world);
        }
        out["cases"].push_back(row);
    }
    return out;
}
