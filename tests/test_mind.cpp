#include <algorithm>
#include <catch2/catch_test_macros.hpp>

#include "civ/world.hpp"

using namespace civ;

namespace {
void run(World& w, int days) {
    for (int d = 0; d < days; ++d) w.step();
}
double& strength(Citizen& c, Memory m) { return c.memory[static_cast<size_t>(m)]; }
Params effects(double memory, double goal) {
    Params p;
    p.memoryEffect = memory;
    p.goalEffect = goal;
    return p;
}
// A grown person with work.
int somebody(const World& w) {
    for (int id : w.living)
        if (w.age(w.citizens[id]) >= 25 && w.age(w.citizens[id]) < 40 && w.citizens[id].site >= 0) return id;
    return -1;
}
}  // namespace

TEST_CASE("the same person with other memories chooses differently") {
    for (const Rules& rules : {capitalism(), communism()}) {
        World calm(3, Params{}, rules), hurt(3, Params{}, rules);
        run(calm, 8 * kWeek);
        run(hurt, 8 * kWeek);
        REQUIRE(calm.hash() == hurt.hash());
        const int id = somebody(calm);
        REQUIRE(id >= 0);
        for (World* w : {&calm, &hurt}) {
            Citizen& c = w->citizens[id];
            c.traits = {0.5, 0.5, 0.45, 0.5, 0.0, 0.5, 0.5};
            c.mind = c.traits;
        }
        strength(hurt.citizens[id], Memory::Hunger) = 0.5;
        strength(hurt.citizens[id], Memory::Help) = 1;
        run(calm, kWeek);
        run(hurt, kWeek);
        const Citizen &a = calm.citizens[id], &b = hurt.citizens[id];
        INFO(rules.name << ": " << name(a.goal) << " / " << name(b.goal));
        CHECK(a.goal != b.goal);
        CHECK(b.mind.risk < a.mind.risk - 0.05);          // hunger makes careful
        CHECK(b.mind.trust > a.mind.trust + 0.1);        // help builds trust
        CHECK(a.traits.trust == b.traits.trust);         // the character from birth stays
        REQUIRE_FALSE(b.decisions.empty());
        CHECK(b.decisions.back().goal == b.goal);
        CHECK(b.decisions.back().score >= b.decisions.back().otherScore);
    }
}

TEST_CASE("memories build up, stay below one and fade") {
    Params p;
    p.memoryYears = 1;
    World w(5, p, communism());
    run(w, 8 * kWeek);
    Citizen& c = w.citizens[somebody(w)];
    const int id = c.id;
    for (int i = 0; i < 50; ++i) w.remember(c, Memory::Robbed, 0.3);
    CHECK(strength(c, Memory::Robbed) <= 1);
    strength(c, Memory::Robbed) = 0.8;  // nobody owns anything in this world, so no new theft adds to it
    run(w, 51 * kWeek);
    REQUIRE(w.citizens[id].alive);
    const double left = strength(w.citizens[id], Memory::Robbed);
    CHECK(left > 0.39);
    CHECK(left < 0.42);
}

TEST_CASE("a death stays in the memory of the family") {
    World w(1, Params{}, capitalism());
    run(w, 40 * kYear);
    int lost = 0;
    for (const Citizen& c : w.citizens)
        if (!c.alive && c.deathDay > w.day() - kYear)
            for (int k : c.children)
                if (w.citizens[k].alive) { ++lost; CHECK(w.citizens[k].memory[static_cast<size_t>(Memory::Grief)] > 0.2); }
    CHECK(lost > 0);
}

TEST_CASE("without the effects, choices follow the traits from birth") {
    World w(2, effects(0, 0), capitalism());
    run(w, 10 * kYear);
    for (int id : w.living) {
        const Citizen& c = w.citizens[id];
        CHECK(c.mind.trust == c.traits.trust);
        CHECK(c.mind.patience == c.traits.patience);
        CHECK(c.mind.ambition == c.traits.ambition);
    }
    CHECK(World(2, effects(0, 0), capitalism()).hash() != World(2, effects(1, 0), capitalism()).hash());
}

TEST_CASE("minds stay in range and every goal has a reason") {
    for (const Rules& rules : {capitalism(), communism()}) {
        World w(6, effects(3, 3), rules);
        for (int year = 0; year < 30; ++year) {
            run(w, kYear);
            for (int id : w.living) {
                const Citizen& c = w.citizens[id];
                for (double v : {c.mind.ambition, c.mind.risk, c.mind.altruism, c.mind.sociability, c.mind.patience, c.mind.trust})
                    REQUIRE((v >= 0 && v <= 1));
                for (double m : c.memory) REQUIRE((m >= 0 && m <= 1));
                for (const Decision& d : c.decisions) REQUIRE((d.score >= d.otherScore && d.goal != d.other && *d.why));
            }
        }
        CHECK(w.audit().empty());
    }
}
