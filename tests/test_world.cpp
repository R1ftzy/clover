#include <algorithm>
#include <catch2/catch_test_macros.hpp>

#include "civ/world.hpp"

using namespace civ;

static void run(World& w, int days) {
    for (int d = 0; d < days; ++d) w.step();
}

TEST_CASE("both worlds start with the same land, people and total stocks") {
    World a(7, Params{}, capitalism()), b(7, Params{}, communism());
    REQUIRE(a.citizens.size() == b.citizens.size());
    for (size_t i = 0; i < a.citizens.size(); ++i) {
        CHECK(a.citizens[i].name == b.citizens[i].name);
        CHECK(a.citizens[i].birthDay == b.citizens[i].birthDay);
        CHECK(a.citizens[i].spouse == b.citizens[i].spouse);
        CHECK(a.citizens[i].traits.ambition == b.citizens[i].traits.ambition);
    }
    REQUIRE(a.sites.size() == b.sites.size());
    for (size_t i = 0; i < a.sites.size(); ++i) CHECK(a.sites[i].cell == b.sites[i].cell);
    CHECK(a.flows.initial == b.flows.initial);
    CHECK(a.living.size() == 100);
}

TEST_CASE("the same seed gives the same world, another seed does not") {
    for (const Rules& rules : {capitalism(), communism()}) {
        World a(11, Params{}, rules), b(11, Params{}, rules), c(12, Params{}, rules);
        for (int year = 0; year < 5; ++year) {
            run(a, kYear);
            run(b, kYear);
            REQUIRE(a.hash() == b.hash());
        }
        run(c, 5 * kYear);
        CHECK(a.hash() != c.hash());
    }
}

TEST_CASE("paired founder health ignores unrelated draws and skipped illness checks") {
    Params p;
    p.pairedHealth = true;
    p.waterNeed = 100;
    p.gatherWater = p.initialStockDays = 0;
    p.illnessChance = 1;
    World a(1, p, capitalism()), b(1, p, capitalism());
    // Both citizens are sick on day zero, but only one draws a duration.
    b.citizens[0].sickUntil = 1;
    b.rngLife.next();
    a.step();
    b.step();
    b.citizens[0].sickUntil = a.citizens[0].sickUntil;
    run(a, 28);
    run(b, 28);
    REQUIRE(a.living.size() < 100);
    for (int id = 0; id < p.population; ++id) {
        CHECK(a.citizens[id].deathDay == b.citizens[id].deathDay);
        CHECK(a.citizens[id].sickUntil == b.citizens[id].sickUntil);
    }
}

TEST_CASE("resources and money are conserved every day") {
    for (std::uint64_t seed : {1, 2, 3})
        for (const Rules& rules : {capitalism(), communism()}) {
            World w(seed, Params{}, rules);
            for (int d = 0; d < 3 * kYear; ++d) {
                w.step();
                const std::string error = w.audit();
                INFO(rules.name << " seed " << seed << " day " << d << ": " << error);
                REQUIRE(error.empty());
            }
        }
}

TEST_CASE("links between people and sites stay consistent") {
    for (std::uint64_t seed : {4, 5})
        for (const Rules& rules : {capitalism(), communism()}) {
            World w(seed, Params{}, rules);
            for (int month = 0; month < 30 * 12; ++month) {
                run(w, kMonth);
                REQUIRE(std::is_sorted(w.living.begin(), w.living.end()));
                for (const Site& s : w.sites) {
                    REQUIRE(static_cast<int>(s.workers.size()) <= s.capacity);
                    for (int id : s.workers) REQUIRE((w.citizens[id].alive && w.citizens[id].site == s.id));
                    if (s.owner >= 0) REQUIRE(w.citizens[s.owner].alive);
                }
                size_t alive = 0;
                for (const Citizen& c : w.citizens) {
                    alive += c.alive;
                    if (!c.alive) { REQUIRE(c.site == -1); continue; }
                    if (c.spouse >= 0) REQUIRE((w.citizens[c.spouse].alive && w.citizens[c.spouse].spouse == c.id));
                    if (c.guardian >= 0) REQUIRE((w.citizens[c.guardian].alive && w.citizens[c.guardian].guardian < 0));
                }
                REQUIRE(alive == w.living.size());
            }
        }
}

TEST_CASE("the institutions follow their rules") {
    World a(9, Params{}, capitalism()), b(9, Params{}, communism());
    run(a, 10 * kYear);
    run(b, 10 * kYear);
    CHECK(std::any_of(a.sites.begin(), a.sites.end(), [](const Site& s) { return s.owner >= 0; }));
    CHECK(std::none_of(b.sites.begin(), b.sites.end(), [](const Site& s) { return s.owner >= 0; }));
    CHECK(a.flows.money > 0);
    CHECK(b.flows.money == 0);
}

TEST_CASE("time moves on and a century runs") {
    for (const Rules& rules : {capitalism(), communism()}) {
        World w(1, Params{}, rules);
        run(w, 100 * kYear);
        CHECK(w.day() == 100 * kYear);
        CHECK(w.history.size() == 1200);
        CHECK(w.citizens.size() > 100);  // children were born
        CHECK(w.audit().empty());
    }
}

TEST_CASE("prices stay in range when nobody is left") {
    Params p;
    p.productivity[Water] = 0.001;
    p.gatherWater = 0;
    World w(2, p, capitalism());
    run(w, 60 * kYear);
    CHECK(w.living.empty());
    for (Money price : w.marketPrice) CHECK((price > 0 && price <= w.flows.money));
    CHECK(w.audit().empty());
}

TEST_CASE("empty mines do not break either world") {
    for (const Rules& rules : {capitalism(), communism()}) {
        Params p;
        p.mineDeposit = 500;
        World w(2, p, rules);
        run(w, 10 * kYear);
        int mines = 0;
        for (const Site& s : w.sites) mines += s.output == Materials;
        CHECK(w.flows.produced[Materials] <= units(500) * mines);
        CHECK(w.audit().empty());
    }
}

TEST_CASE("hybrid rules are refused, not faked") {
    ExperimentConfig c = defaultExperiment();
    CHECK(validate(c).empty());
    c.worlds[0].allocation = Allocation::Plan;
    CHECK_FALSE(validate(c).empty());
    CHECK_THROWS(Simulation(c));
}
