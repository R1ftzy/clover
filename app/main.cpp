#include <algorithm>
#include <chrono>
#include <cstdio>
#include <fstream>
#include <map>
#include <stdexcept>
#include <string>
#include <thread>

#include "batch.hpp"
#include "civ/world.hpp"
#include "config_json.hpp"
#include "server.hpp"

using nlohmann::json;
using namespace civ;

namespace {
const char* kUsage =
    "clover run    [options]                 one run, a table on the screen\n"
    "clover batch  [options] [--runs 20]     many seeds, mean / median / sd / min / max\n"
    "clover sensitivity [options] [--runs 10] [--step 0.25] [--only params.birthChance]\n"
    "                                        change one assumption at a time\n"
    "clover serve  [options] [--port 8130] [--web DIR]\n"
    "options: --config FILE  --seed N  --years N  --population N  --out FILE  --threads N\n";

void save(const std::string& path, const json& j) {
    std::ofstream out(path);
    out << j.dump(1) << '\n';
    if (!out) throw std::runtime_error("cannot write " + path);
    std::printf("wrote %s\n", path.c_str());
}

int run(const ExperimentConfig& c, const std::string& out) {
    const auto start = std::chrono::steady_clock::now();
    Simulation sim(c);
    for (int d = 0; d < c.days; ++d) sim.step();
    const double seconds = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
    static constexpr Metric shown[] = {Population, HungerDeaths, RealGdpPerCapita, Unemployment, FoodStockDays, FoodInsecurity,
                                       WealthGini, ConsumptionGini, Happiness, Motivation, FoodPrice, MeanWage, OpenSites, Homeless, Investment, Condition, Debt};
    json worlds = json::array();
    bool ok = true;
    for (const World& w : sim.worlds) {
        std::printf("\n%s, seed %llu\nyear", w.rules.name.c_str(), static_cast<unsigned long long>(c.seed));
        for (Metric m : shown) std::printf(" %10.10s", metricInfo()[m].key);
        std::printf("\n");
        const size_t rows = w.history.size(), years = rows / 12, every = std::max<size_t>(1, years / 20);
        for (size_t y = 0; y < years; y += (y == 0 && every > 1) ? every - 1 : every) {
            std::printf("%4d", static_cast<int>(y + 1));
            for (Metric m : shown) {
                double v = 0;  // sums for deaths, means for the rest
                for (size_t i = y * 12; i < y * 12 + 12; ++i) v += w.history[i].value[m];
                std::printf(" %10.3f", m == HungerDeaths ? v : v / 12);
            }
            std::printf("\n");
        }
        const std::string audit = w.audit();
        ok &= audit.empty();
        std::printf("audit: %s   hash: %016llx\n", audit.empty() ? "every unit and coin accounted for" : audit.c_str(),
                    static_cast<unsigned long long>(w.hash()));
        json history = json::array();
        for (const MetricRow& r : w.history) history.push_back(rowToJson(r));
        worlds.push_back({{"name", w.rules.name}, {"hash", std::to_string(w.hash())}, {"audit", audit}, {"history", history}});
    }
    std::printf("\n%d days in %.2f s\n", c.days, seconds);
    if (!out.empty()) save(out, {{"config", configToJson(c)}, {"metrics", metricInfoJson()}, {"worlds", worlds}});
    return ok ? 0 : 1;
}

int batch(const ExperimentConfig& c, int runs, int threads, const std::string& out) {
    const json r = runBatch(c, runs, threads);
    int bad = 0;
    for (const json& w : r["worlds"]) {
        std::printf("\n%s: %d runs, %d years, %d extinct. Mean of the last year of each run.\n", w["name"].get<std::string>().c_str(),
                    runs, c.days / kYear, w["extinctRuns"].get<int>());
        std::printf("%-22s %10s %10s %10s %10s %10s\n", "", "mean", "median", "sd", "min", "max");
        auto line = [](const std::string& key, const json& s) {
            std::printf("%-22s", key.c_str());
            for (const char* f : {"mean", "median", "sd", "min", "max"}) std::printf(" %10.3f", s[f].get<double>());
            std::printf("\n");
        };
        for (const MetricInfo& m : metricInfo())
            if (w["lastYear"][m.key]["n"].get<int>() > 0) line(m.key, w["lastYear"][m.key]);
        line("hunger deaths, total", w["wholeRun"]["hunger_deaths"]);
        for (const json& s : w["perSeed"]) bad += !s["audit"].get<std::string>().empty();
    }
    std::printf("\naudit failures: %d\n", bad);
    if (!out.empty()) save(out, r);
    return bad ? 1 : 0;
}

int sensitivity(const ExperimentConfig& c, int runs, int threads, double step, const std::string& only, const std::string& out) {
    const json r = runSensitivity(c, runs, threads, step, only);
    static constexpr const char* shown[] = {"population", "real_gdp_per_capita", "food_insecurity", "wealth_gini", "happiness", "homeless"};
    int bad = 0;
    std::printf("%d runs of %d years for each case. Means of the last year.\n", runs, c.days / kYear);
    for (size_t w = 0; w < c.worlds.size(); ++w) {
        std::printf("\n%-32s %7s %7s", c.worlds[w].name.c_str(), "factor", "extinct");
        for (const char* k : shown) std::printf(" %10.10s", k);
        std::printf("\n");
        for (const json& row : r["cases"]) {
            const json& v = row["worlds"][w];
            std::printf("%-32s %7.2f %7d", row["name"].get<std::string>().c_str(), row["factor"].get<double>(), v["extinctRuns"].get<int>());
            for (const char* k : shown) std::printf(" %10.3f", v[k]["mean"].is_null() ? 0.0 : v[k]["mean"].get<double>());
            std::printf("\n");
            bad += v["auditFailures"].get<int>();
        }
    }
    std::printf("\ncases that the limits refuse: %d, audit failures: %d\n", static_cast<int>(r["skipped"].size()), bad);
    if (!out.empty()) save(out, r);
    return bad ? 1 : 0;
}
}  // namespace

int main(int argc, char** argv) {
    try {
        const std::string mode = argc > 1 ? argv[1] : "";
        if (mode != "run" && mode != "batch" && mode != "serve" && mode != "sensitivity") {
            std::fputs(kUsage, stderr);
            return 2;
        }
        std::map<std::string, std::string> opt;
        static const std::vector<std::string> known{"--config", "--seed", "--years", "--population", "--out",
                                                    "--threads", "--runs", "--port", "--web", "--step", "--only"};
        for (int i = 2; i < argc; i += 2) {
            if (std::find(known.begin(), known.end(), argv[i]) == known.end() || i + 1 >= argc)
                throw std::invalid_argument(std::string("unknown option or missing value: ") + argv[i]);
            opt[argv[i]] = argv[i + 1];
        }
        auto number = [&](const char* key, int fallback) {
            if (!opt.count(key)) return fallback;
            size_t used = 0;
            const int v = std::stoi(opt[key], &used);
            if (used != opt[key].size()) throw std::invalid_argument(std::string(key) + " must be a whole number");
            return v;
        };
        ExperimentConfig c = opt.count("--config") ? loadConfig(opt["--config"]) : defaultExperiment();
        if (opt.count("--seed")) c.seed = std::stoull(opt["--seed"]);
        c.params.population = number("--population", c.params.population);
        const int years = number("--years", 0);
        if (years < 0 || years > 100'000) throw std::invalid_argument("--years must be 1 to 100000");
        if (years) c.days = years * kYear;
        if (const std::string error = validate(c); !error.empty()) throw std::invalid_argument(error);
        if (mode == "run") return run(c, opt["--out"]);
        if (mode == "serve") return serve(c, opt["--web"], number("--port", 8130));
        const int cores = std::max(1, static_cast<int>(std::thread::hardware_concurrency()));
        if (mode == "sensitivity")
            return sensitivity(c, number("--runs", 10), number("--threads", cores), opt.count("--step") ? std::stod(opt["--step"]) : 0.25,
                               opt["--only"], opt["--out"]);
        return batch(c, number("--runs", 20), number("--threads", cores), opt["--out"]);
    } catch (const std::exception& e) {
        std::fprintf(stderr, "error: %s\n", e.what());
        return 2;
    }
}
