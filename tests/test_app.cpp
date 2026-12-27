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
    c.params.foodNeed = 1.25;
    c.worlds[1].planReportNoise = 0.3;
    CHECK(configToJson(configFromJson(configToJson(c))) == configToJson(c));
}

TEST_CASE("wrong configs are refused") {
    CHECK_THROWS(configFromJson({{"sed", 1}}));
    CHECK_THROWS(configFromJson({{"params", {{"foodNeeed", 1}}}}));
    CHECK_THROWS(configFromJson({{"params", {{"population", "many"}}}}));
    CHECK_THROWS(configFromJson(json::parse(R"({"worlds":[{"preset":"feudalism"}]})")));
    CHECK_THROWS(configFromJson(json::parse(R"({"worlds":[{"preset":"communism","allocation":"market"}]})")));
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
