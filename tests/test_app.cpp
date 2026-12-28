#include <catch2/catch_test_macros.hpp>
#include <chrono>
#include <thread>

#include "batch.hpp"
#include "config_json.hpp"
#include "server.hpp"

using nlohmann::json;
using namespace civ;

TEST_CASE("a config survives the trip through JSON") {
    ExperimentConfig c = defaultExperiment();
    c.seed = 42;
    c.params.pairedHealth = true;
    c.params.foodNeed = 1.25;
    c.worlds[1].planReportNoise = 0.3;
    CHECK(configToJson(configFromJson(configToJson(c))) == configToJson(c));
}

TEST_CASE("wrong configs are refused") {
    CHECK_THROWS(configFromJson({{"days", 60.75}}));
    CHECK_THROWS(configFromJson({{"days", 4294967297ULL}}));
    CHECK_THROWS(configFromJson({{"seed", -1}}));
    CHECK_THROWS(configFromJson({{"seed", 1.5}}));
    CHECK_THROWS(configFromJson({{"params", {{"population", 100.5}}}}));
    CHECK_THROWS(configFromJson({{"params", {{"siteCapacity", {8, 6, 6.5, 8, 10}}}}}));
    CHECK_THROWS(configFromJson(json::parse(R"({"worlds":[{"loanYears":1.5}]})")));
    CHECK_THROWS(configFromJson({{"sed", 1}}));
    CHECK_THROWS(configFromJson({{"params", {{"foodNeeed", 1}}}}));
    CHECK_THROWS(configFromJson({{"params", {{"population", "many"}}}}));
    CHECK_THROWS(configFromJson(json::parse(R"({"worlds":[{"preset":"feudalism"}]})")));
    CHECK_THROWS(configFromJson(json::parse(R"({"worlds":[{"preset":"communism","allocation":"market"}]})")));
}

TEST_CASE("batch totals and extinction match the final population even between monthly reports") {
    ExperimentConfig c = defaultExperiment();
    c.params.waterNeed = 100;
    c.params.gatherWater = c.params.initialStockDays = 0;
    for (int days : {29, 30, 31, 60}) {
        CAPTURE(days);
        c.days = days;
        Simulation sim(c);
        for (int i = 0; i < days; ++i) sim.step();
        const json batch = runBatch(c, 1, 1);
        const json sensitivity = runSensitivity(c, 1, 1, 0.25, "params.waterNeed");
        for (size_t i = 0; i < sim.worlds.size(); ++i) {
            const World& w = sim.worlds[i];
            const auto& report = batch["worlds"][i];
            const auto& totals = report["wholeRun"];
            int hunger = 0;
            for (const auto& person : w.citizens)
                hunger += person.cause == Cause::Hunger || person.cause == Cause::Thirst;
            CHECK(totals["hunger_deaths"]["mean"] == hunger);
            CHECK(totals["deaths"]["mean"] == w.citizens.size() - w.living.size());
            CHECK(totals["births"]["mean"] == w.citizens.size() - c.params.population);
            CHECK(report["extinctRuns"] == int(w.living.empty()));
            CHECK(sensitivity["cases"][0]["worlds"][i]["extinctRuns"] == int(w.living.empty()));
        }
        if (days == 60) CHECK(batch["worlds"][1]["lastYear"]["population"]["mean"] == 1.5);
    }
}

TEST_CASE("dashboard reset preserves unsigned 64-bit seeds and rejects invalid values atomically") {
    ExperimentConfig c = defaultExperiment();
    Runner r(c);
    for (auto seed : {9007199254740993ULL, 18446744073709551615ULL}) {
        c.seed = seed;
        const json state = r.control({{"action", "reset"}, {"seed", std::to_string(seed)}});
        CHECK(state["seedText"] == std::to_string(seed));
        CHECK(state["seed"] == seed);
        Runner direct(c);
        const json step = {{"action", "step"}, {"days", 30}};
        CHECK(r.control(step).dump() == direct.control(step).dump());
    }
    for (const auto& seed : json::parse(R"(["", "-1", "1.2", "1x", "18446744073709551616", -1, 1.5])"))
        CHECK_THROWS(r.control({{"action", "reset"}, {"seed", seed}}));
    CHECK_THROWS(r.control({{"action", "reset"}, {"days", 30.5}}));
    CHECK(r.state()["day"] == 30);
    CHECK(r.state()["seedText"] == "18446744073709551615");
}

TEST_CASE("a batch does not depend on the number of threads") {
    ExperimentConfig c = defaultExperiment();
    c.days = 2 * kYear;
    const json one = runBatch(c, 4, 1), many = runBatch(c, 4, 4);
    CHECK(one.dump() == many.dump());
    CHECK(one["worlds"][0]["perSeed"][0]["hash"] != one["worlds"][0]["perSeed"][1]["hash"]);
    CHECK(one["worlds"][0]["lastYear"]["population"]["n"] == 4);
}

TEST_CASE("the runner plays, pauses, steps and resets") {
    Runner r(defaultExperiment());
    CHECK(r.state()["day"] == 0);
    CHECK(r.control({{"action", "step"}, {"days", 45}})["day"] == 45);
    CHECK(r.history(0, -1).size() == 1);
    CHECK(r.citizen(1, 0)["events"].is_array());
    for (const auto& w : r.state()["worlds"]) {
        int people = 0, workers = 0, employed = 0;
        for (const auto& h : w["houses"]) people += h[2].get<int>();
        for (const auto& c : w["camps"]) people += c[1].get<int>();
        CHECK(people == w["population"]);
        for (const auto& c : w["commutes"]) employed += c[2].get<int>();
        for (const auto& s : w["sites"]) workers += s["workers"].get<int>();
        CHECK(employed == workers);
    }
    CHECK_THROWS(r.citizen(0, 999999));
    CHECK_THROWS(r.map(5));
    CHECK_THROWS(r.control({{"action", "explode"}}));
    r.control({{"action", "speed"}, {"speed", 2000}});
    r.control({{"action", "play"}});
    std::this_thread::sleep_for(std::chrono::milliseconds(300));
    const int day = r.control({{"action", "pause"}})["day"];
    CHECK(day > 45);
    CHECK_THROWS(r.control({{"action", "reset"}, {"population", 1}}));
    CHECK(r.state()["day"] == day);  // a refused reset changes nothing
    CHECK(r.control({{"action", "reset"}, {"seed", 5}})["day"] == 0);
}
