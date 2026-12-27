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
    std::uint64_t hash = 0;
    std::string audit;
};

Outcome outcome(const World& w) {
    Outcome o;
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

json runBatch(const ExperimentConfig& config, int runs, int threads) {
    if (runs < 1 || runs > 100'000) throw std::invalid_argument("runs must be 1 to 100000");
    std::vector<std::vector<Outcome>> results(runs);  // [run][world], so thread order does not matter
    std::atomic<int> next{0};
    auto work = [&] {
        for (int i; (i = next++) < runs;) {
            ExperimentConfig c = config;
            c.seed += static_cast<std::uint64_t>(i);
            Simulation sim(c);
            for (int d = 0; d < c.days; ++d) sim.step();
            for (const World& w : sim.worlds) results[i].push_back(outcome(w));
        }
    };
    std::vector<std::thread> pool;
    for (int t = 0; t < std::clamp(threads, 1, runs); ++t) pool.emplace_back(work);
    for (std::thread& t : pool) t.join();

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
            extinct += o.lastYear[Population] < 1;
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
