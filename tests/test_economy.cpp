#include <catch2/catch_approx.hpp>
#include <catch2/catch_test_macros.hpp>
#include <limits>

#include "civ/world.hpp"

using namespace civ;
using Catch::Approx;

TEST_CASE("cost uses whole-unit prices") {
    CHECK(cost(coins(2.5), units(4)) == coins(10));
    CHECK(cost(coins(1), 1) == kCoin / 1000);
}

TEST_CASE("gini has the textbook values") {
    CHECK(gini({1, 1, 1, 1}) == Approx(0));
    CHECK(gini({0, 0, 0, 1}) == Approx(0.75));  // (n - 1) / n
    CHECK(gini({1, 2, 3}) == Approx(2.0 / 9));
    CHECK(gini({}) == 0);
    CHECK(gini({0, 0}) == 0);
}

TEST_CASE("median and summary") {
    CHECK(median({3, 1, 2}) == 2);
    CHECK(median({4, 1, 2, 3}) == Approx(2.5));
    const Summary s = summarize({2, 4, 4, 4, 5, 5, 7, 9, std::numeric_limits<double>::quiet_NaN()});
    CHECK(s.n == 8);
    CHECK(s.mean == Approx(5));
    CHECK(s.sd == Approx(2.13809).epsilon(1e-4));
    CHECK(s.min == 2);
    CHECK(s.max == 9);
}

TEST_CASE("a trade moves goods and money, and refuses to go below zero") {
    World w(1, Params{}, capitalism());
    Citizen& c = w.citizens[0];
    Site& s = w.sites[0];
    const Party p{PartyKind::Citizen, 0};
    s.account.stock[Food] = units(10);
    c.account.money = coins(5);
    const Qty pantry = c.account.stock[Food];
    const Money till = s.account.money;
    w.trade(c.account, p, s, Food, units(3), coins(1.5));
    CHECK(c.account.stock[Food] == pantry + units(3));
    CHECK(s.account.stock[Food] == units(7));
    CHECK(c.account.money == coins(0.5));
    CHECK(s.account.money == till + coins(4.5));
    CHECK_THROWS(w.trade(c.account, p, s, Food, units(1), coins(1.5)));
    CHECK_THROWS(w.trade(c.account, p, s, Food, units(8), 0));
}

TEST_CASE("the audit finds goods or money from nowhere") {
    World w(1, Params{}, capitalism());
    REQUIRE(w.audit().empty());
    w.citizens[0].account.stock[Food] += 1;
    CHECK_FALSE(w.audit().empty());
    w.citizens[0].account.stock[Food] -= 1;
    w.citizens[0].account.money += 1;
    CHECK_FALSE(w.audit().empty());
}

TEST_CASE("production needs labor and inputs") {
    Params p;
    p.gatherFood = p.gatherWater = 0;
    for (const Rules& rules : {capitalism(), communism()}) {
        World w(3, p, rules);
        // Take all water away from the farms.
        for (Site& s : w.sites)
            if (s.output == Food) {
                w.flows.initial[Water] -= s.account.stock[Water];
                s.account.stock[Water] = 0;
            }
        w.step();
        CHECK(w.flows.produced[Food] == 0);
        CHECK(w.flows.produced[Water] > 0);
        CHECK(w.audit().empty());

        World idle(3, p, rules);
        for (Citizen& c : idle.citizens) idle.leaveJob(c, "test");
        idle.step();
        for (Qty q : idle.flows.produced) CHECK(q == 0);
    }
}

TEST_CASE("without production people run out of food and die of it") {
    for (const Rules& rules : {capitalism(), communism()}) {
        Params p;
        p.productivity[Food] = 0.001;
        World w(5, p, rules);
        for (int d = 0; d < 2 * kYear; ++d) w.step();
        int hunger = 0;
        for (const Citizen& c : w.citizens) hunger += c.cause == Cause::Hunger;
        CHECK(hunger > 50);
        CHECK(w.audit().empty());
    }
}

TEST_CASE("hungry people gather, but nature feeds only a few") {
    Params p;
    p.productivity[Food] = 0.001;
    World w(5, p, capitalism());
    for (int d = 0; d < 2 * kYear; ++d) w.step();
    CHECK(w.flows.produced[Food] > 0);
    CHECK(w.living.size() < 60);
    CHECK(w.audit().empty());
}
