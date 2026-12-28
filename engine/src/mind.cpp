// Memories and goals. The same rules in both worlds; no random draws.
#include <algorithm>
#include <cmath>
#include <iterator>

#include "civ/world.hpp"

namespace civ {

const char* name(Memory m) {
    switch (m) {
        case Memory::Hunger: return "hunger";
        case Memory::Jobless: return "no work";
        case Memory::Homeless: return "no home";
        case Memory::Robbed: return "theft";
        case Memory::LostSavings: return "lost savings";
        case Memory::Help: return "help from others";
        case Memory::Grief: return "a death";
        case Memory::Count: break;
    }
    return "";
}

namespace {

// How far a memory at full strength moves each trait.
struct Shift { double ambition, risk, altruism, sociability, patience, trust; };
constexpr Shift kMemoryShift[kMemories] = {
    {0, -0.2, 0, 0, 0.2, -0.1},       // hunger
    {0.1, -0.2, 0, 0, 0.1, 0},        // no work
    {0.1, 0, 0, 0, 0.1, -0.1},        // no home
    {0, 0, -0.2, 0, 0, -0.4},         // theft
    {0, -0.4, 0, 0, 0, -0.3},         // lost savings
    {0, 0, 0.2, 0.1, 0, 0.3},         // help
    {0, -0.1, 0, -0.15, 0, 0},        // a death
};
Shift shiftOf(Goal g) {
    switch (g) {
        case Goal::Survive: return {0, 0, -0.3, 0, 0.3, 0};
        case Goal::FindWork: return {0, 0, 0, 0, 0.2, 0};
        case Goal::GetHome: return {0, 0, 0, 0, 0.2, 0};
        case Goal::StartFamily: return {0, 0, 0, 0.2, 0, 0};
        case Goal::AcquireWealth: return {0.15, 0.1, 0, 0, 0.15, 0};
        case Goal::HelpOthers: return {0, 0, 0.2, 0, 0, 0};
        case Goal::ImproveLife: return {0, 0, 0, 0, -0.2, 0};
    }
    return {};
}

}  // namespace

void World::remember(Citizen& c, Memory m, double strength) {
    const auto i = static_cast<size_t>(m);
    c.memory[i] += (1 - c.memory[i]) * std::clamp(strength, 0.0, 1.0);
    c.memoryDay[i] = day_;
}

void World::remind(Citizen& c) {
    const double keep = std::exp2(-static_cast<double>(kWeek) / (params.memoryYears * kYear));
    for (double& m : c.memory) m *= keep;
    if (c.nutrition < 0.8) remember(c, Memory::Hunger, 0.6 * (0.8 - c.nutrition));
    if (c.joblessDays > 0 && c.joblessDays % kMonth == 0) remember(c, Memory::Jobless, 0.2);
    if (c.dwelling < 0) remember(c, Memory::Homeless, 0.04);
}

double World::familyDrive(const Citizen& c) const {
    return 1 + params.goalEffect * (c.goal == Goal::StartFamily ? 0.5 : -0.2);
}

void World::chooseGoal(Citizen& c) {
    const bool grown = adult(c);
    const int years = age(c);
    const double fed = std::min(c.nutrition, c.hydration), eff = params.memoryEffect;
    auto felt = [&](Memory m) { return eff * c.memory[static_cast<size_t>(m)]; };
    struct Option { Goal goal; double now, past; const char* why; const char* whyPast; };

    bool wantsFamily = false;
    if (grown && c.spouse < 0) wantsFamily = years >= 18 && years < 45;
    else if (grown) {
        const Citizen& o = citizens[c.spouse];
        const Citizen& mother = c.sex == Sex::Female ? c : o;
        int kids = 0;
        for (int k : c.children) kids += citizens[k].alive;
        wantsFamily = age(mother) < 43 && mother.pregnantUntil < 0 && kids < (c.desiredChildren + o.desiredChildren) / 2.0;
    }
    // Each goal has a part from the present and a part from the past.
    const Option options[] = {
        {Goal::Survive, 3 * (1 - fed), 0.3 * felt(Memory::Hunger), "is short of food or water", "remembers hunger"},
        {Goal::FindWork, grown && c.joblessDays > 0 ? 0.8 : 0, grown && c.joblessDays > 0 ? 0.2 * felt(Memory::Jobless) : 0,
         "has no work", "remembers a long time without work"},
        {Goal::GetHome, grown ? 0.9 * (1 - c.space) : 0, grown ? 0.3 * felt(Memory::Homeless) : 0, "has too little room", "remembers life without a home"},
        {Goal::StartFamily, wantsFamily ? 0.35 + 0.35 * c.traits.sociability : 0, wantsFamily ? -0.3 * felt(Memory::Grief) : 0,
         c.spouse < 0 ? "is single" : "wants another child", ""},
        {Goal::AcquireWealth, grown ? 0.8 * c.traits.ambition : 0, grown ? 0.2 * (felt(Memory::Hunger) + felt(Memory::Jobless)) : 0,
         "is ambitious", "remembers bad times"},
        {Goal::HelpOthers, grown ? 0.8 * c.traits.altruism : 0, grown ? 0.3 * felt(Memory::Help) - 0.3 * felt(Memory::Robbed) : 0,
         "cares about others", "remembers help from others"},
        {Goal::ImproveLife, 0.2 + 0.4 * (1 - c.comfort), 0, "wants more comfort", ""},
    };
    auto score = [&](const Option& o) { return o.now + o.past + (o.goal == c.goal ? 0.1 : 0.0); };  // people do not switch for a small gain
    const Option *best = nullptr, *second = nullptr;
    for (const Option& o : options) {
        if (!best || score(o) > score(*best)) { second = best; best = &o; }
        else if (!second || score(o) > score(*second)) second = &o;
    }
    if (best->goal == c.goal && !c.decisions.empty()) return;
    c.decisions.push_back({day_, best->goal, second->goal, score(*best), score(*second), best->past > best->now ? best->whyPast : best->why});
    if (c.decisions.size() > 12) c.decisions.pop_front();
    c.goal = best->goal;
}

void World::shapeMind(Citizen& c) {
    c.mind = c.traits;
    auto move = [&](const Shift& s, double by) {
        if (by == 0) return;
        c.mind.ambition += by * s.ambition;
        c.mind.risk += by * s.risk;
        c.mind.altruism += by * s.altruism;
        c.mind.sociability += by * s.sociability;
        c.mind.patience += by * s.patience;
        c.mind.trust += by * s.trust;
    };
    for (int m = 0; m < kMemories; ++m) move(kMemoryShift[m], params.memoryEffect * c.memory[static_cast<size_t>(m)]);
    if (adult(c)) move(shiftOf(c.goal), params.goalEffect);
    for (double Personality::* t : {&Personality::ambition, &Personality::risk, &Personality::altruism, &Personality::sociability,
                                    &Personality::patience, &Personality::trust})
        c.mind.*t = std::clamp(c.mind.*t, 0.0, 1.0);
}

}  // namespace civ
