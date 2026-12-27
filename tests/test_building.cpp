#include <catch2/catch_approx.hpp>
#include <catch2/catch_test_macros.hpp>
#include <numeric>

#include "batch.hpp"
#include "civ/world.hpp"

using namespace civ;
using Catch::Approx;

static void run(World& w, int days) {
    for (int d = 0; d < days; ++d) w.step();
}

TEST_CASE("building uses labor, materials and goods, and ends in a site or a home") {
    for (Resource target : {Food, Housing}) {
        World w(3, Params{}, communism());
        const int id = w.startProject(target, -1);
        REQUIRE(id >= 0);
        const size_t homes = w.homes.size();
        const auto need = w.buildCost(target);
        Site& s = w.sites[id];
        for (Citizen& c : w.citizens) w.leaveJob(c, "test");  // nobody else works or uses inputs
        w.step();
        CHECK(w.sites[id].progress == 0);  // no builders, no materials
        for (Resource r : {Materials, Goods}) {
            const Qty q = w.projectNeeds(s, r);
            s.account.stock[r] += q;
            w.flows.initial[r] += q;
        }
        int hired = 0;
        for (int c : w.living)
            if (hired < s.capacity && w.canWork(w.citizens[c]) && w.citizens[c].guardian < 0) { w.hire(w.citizens[c], s); ++hired; }
        const Stock before = w.flows.usedAsInput;
        const double progress = w.sites[id].progress;
        w.step();
        CHECK(w.sites[id].progress > progress);
        const double done = w.sites[id].progress;
        CHECK(toUnits(w.flows.usedAsInput[Materials] - before[Materials]) == Approx(done * need[1]).margin(0.01));
        CHECK(w.audit().empty());
        run(w, 2 * kYear);
        if (target == Housing) CHECK(w.homes.size() > homes);
        else CHECK((w.sites[id].produces() && w.sites[id].capacity == w.params.siteCapacity[Food]));
        CHECK(w.audit().empty());
    }
}

TEST_CASE("sites wear out and goods repair them") {
    Params p;
    p.siteWear = 0.5;
    p.productivity[Goods] = 0.001;  // nothing to repair with
    World w(3, p, communism());
    run(w, 2 * kYear);
    double worst = 1;
    for (const Site& s : w.sites)
        if (s.produces()) worst = std::min(worst, s.condition);
    CHECK(worst < 0.5);

    World good(3, Params{}, communism());
    run(good, 2 * kYear);
    for (const Site& s : good.sites)
        if (s.produces()) CHECK(s.condition > 0.7);
}

TEST_CASE("homes and the bank stay consistent for decades") {
    for (std::uint64_t seed : {1, 2, 3})
        for (const Rules& rules : {capitalism(), communism()}) {
            World w(seed, Params{}, rules);
            for (int month = 0; month < 40 * 12; ++month) {
                run(w, kMonth);
                const std::string error = w.audit();  // also deposits == savings, loans == debts
                INFO(rules.name << " seed " << seed << " month " << month << " " << error);
                REQUIRE(error.empty());
                for (const Home& h : w.homes)
                    if (h.owner >= 0) REQUIRE(w.citizens[h.owner].alive);
                for (int id : w.living) {
                    const Citizen& c = w.citizens[id];
                    REQUIRE(c.dwelling < static_cast<int>(w.homes.size()));
                    if (c.dwelling >= 0) REQUIRE(c.home == w.homes[c.dwelling].cell);
                    if (c.guardian >= 0) REQUIRE(c.dwelling == w.citizens[c.guardian].dwelling);
                    if (c.spouse >= 0) REQUIRE(c.dwelling == w.citizens[c.spouse].dwelling);
                }
            }
            if (rules.allocation == Allocation::Plan) CHECK((w.bank.deposits == 0 && w.bank.loans == 0));
            else if (!w.living.empty()) CHECK(w.bank.deposits > 0);
        }
}

TEST_CASE("both worlds can add workplaces") {
    for (const Rules& rules : {capitalism(), communism()}) {
        int grew = 0;
        for (std::uint64_t seed : {1, 2, 3, 4, 5}) {
            World w(seed, Params{}, rules);
            const size_t before = w.sites.size();
            run(w, 50 * kYear);
            size_t now = 0;
            for (const Site& s : w.sites) now += s.produces();
            grew += now > before;
        }
        INFO(rules.name);
        CHECK(grew > 0);
    }
}

TEST_CASE("taxes move money to the treasury and out again as support") {
    Rules r = capitalism();
    r.taxRate = 0.2;
    World w(1, Params{}, r), free(1, Params{}, capitalism());
    bool taxed = false, helped = false;
    for (int d = 0; d < 20 * kYear; ++d) {
        w.step();
        free.step();
        REQUIRE(free.store.money == 0);
        taxed |= w.store.money > 0;
        if (d % kWeek == 0)
            for (const Transaction& t : w.journal) helped |= std::string(t.kind) == "support";
    }
    CHECK(taxed);
    CHECK(helped);
    CHECK(w.store.money < w.flows.money / 10);  // the treasury does not hoard
    CHECK(w.audit().empty());
    ExperimentConfig c = defaultExperiment();
    c.worlds[1].taxRate = 0.2;
    CHECK_FALSE(validate(c).empty());  // no money, no tax
}

TEST_CASE("barter gives both sides what they have less of") {
    World w(4, Params{}, communism());
    for (int id : w.living) {  // half have only food to spare, half only water
        Citizen& c = w.citizens[id];
        if (c.guardian >= 0) continue;
        const Resource r = id % 2 ? Food : Water;
        w.flows.initial[r] += units(100);
        c.account.stock[r] += units(100);
    }
    w.barter();
    CHECK(w.monthBarter > 0);
    CHECK(w.audit().empty());
}

TEST_CASE("a world without any energy and materials can start again") {
    for (const Rules& rules : {capitalism(), communism()}) {
        World w(1, Params{}, rules);
        run(w, kYear);
        auto drop = [&](Account& a) {
            for (Resource r : {Energy, Materials}) {
                w.flows.initial[r] -= a.stock[r];
                a.stock[r] = 0;
            }
        };
        drop(w.store);
        for (Citizen& c : w.citizens) drop(c.account);
        for (Site& s : w.sites) {
            drop(s.account);
            if (s.output != Materials || rules.allocation == Allocation::Plan) continue;
            while (!s.workers.empty()) w.leaveJob(w.citizens[s.workers.back()], "test");
            s.open = false;  // the state that once lasted forever
        }
        REQUIRE(w.audit().empty());
        run(w, 2 * kYear);
        const Qty before = w.flows.produced[Energy];
        run(w, kYear);
        INFO(rules.name);
        CHECK(w.flows.produced[Energy] - before > units(1000));
        CHECK(w.audit().empty());
    }
}

TEST_CASE("a loan that is not paid back ends in a loss for the bank and its savers") {
    World w(2, Params{}, capitalism());
    run(w, 2 * kYear);
    Site* s = nullptr;
    for (Site& x : w.sites)
        if (x.open && x.owner >= 0 && x.produces() && x.debt == 0) { s = &x; break; }
    REQUIRE(s);
    const Money lost = w.bank.account.money * 9 / 10;
    REQUIRE(lost > 0);
    const int id = s->id, owner = s->owner;
    w.pay("loan", w.bank.account, {PartyKind::Bank, 0}, s->account, {PartyKind::Site, id}, lost);
    s->debt = lost;
    s->debtRate = 0.05;
    s->debtMonths = 1;
    w.bank.loans += lost;
    w.pay("test", s->account, {PartyKind::Site, id}, w.store, {PartyKind::Store, 0}, lost);  // the money is gone
    REQUIRE(w.audit().empty());
    run(w, 20 * kWeek);
    CHECK(w.sites[id].debt == 0);
    CHECK(w.sites[id].owner != owner);
    CHECK(w.bank.failures > 0);
    CHECK(w.audit().empty());
}

TEST_CASE("sensitivity changes one setting and finds typing errors") {
    ExperimentConfig c = defaultExperiment();
    c.days = kYear;
    const auto r = runSensitivity(c, 2, 2, 0.5, "params.foodNeed");
    REQUIRE(r["cases"].size() == 3);
    CHECK(r["cases"][1]["name"] == "params.foodNeed");
    CHECK(r["cases"][1]["worlds"][0]["population"]["n"] == 2);
    CHECK_THROWS(runSensitivity(c, 2, 2, 0.5, "params.foodNeeed"));
}
