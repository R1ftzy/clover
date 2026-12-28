// Projects, wear and repair, homes, theft and barter. All of it is the same in
// both worlds; the economies only decide what to build and who lives where.
#include <algorithm>
#include <cmath>

#include "civ/world.hpp"
#include "prices.hpp"

namespace civ {

bool World::relatives(const Citizen& a, const Citizen& b) const {
    return a.mother == b.id || a.father == b.id || b.mother == a.id || b.father == a.id ||
           (a.mother >= 0 && a.mother == b.mother) || (a.father >= 0 && a.father == b.father);
}

std::vector<Household> World::households() const {
    std::vector<int> at(citizens.size(), -1);
    std::vector<Household> out;
    for (int id : living) {
        const Citizen& c = citizens[id];
        if (c.guardian >= 0 || (c.spouse >= 0 && c.spouse < id)) continue;
        at[id] = static_cast<int>(out.size());
        out.push_back({id, {id}});
        if (c.spouse >= 0) {
            at[c.spouse] = at[id];
            out.back().members.push_back(c.spouse);
        }
    }
    for (int id : living)
        if (const int g = citizens[id].guardian; g >= 0) out[at[g]].members.push_back(id);
    return out;
}

std::vector<int> World::residents() const {
    std::vector<int> n(homes.size(), 0);
    for (int id : living)
        if (citizens[id].dwelling >= 0) ++n[citizens[id].dwelling];
    return n;
}

void World::settle(const Household& h, int home) {
    for (int id : h.members) {
        Citizen& c = citizens[id];
        c.dwelling = home;
        c.arrears = 0;
        if (home >= 0) {
            c.home = homes[home].cell;
            c.waitDays = 0;
        }
    }
    note(citizens[h.leader], home >= 0 ? "moved into home " + std::to_string(home) : "became homeless");
}

// ---- projects -------------------------------------------------------------

std::array<double, 3> World::buildCost(Resource target) const {
    if (target == Housing) return {params.homeLabor, params.homeMaterials, params.homeGoods};
    return {params.siteLabor, params.siteMaterials, params.siteGoods};
}

int World::startProject(Resource target, int owner) {
    std::vector<int> homesAt(cells.size(), 0);
    std::vector<int> settled;
    for (int i = 0; i < static_cast<int>(cells.size()); ++i)
        if (cells[i].residential) settled.push_back(i);
    for (const Home& h : homes) ++homesAt[h.cell];
    auto suits = [&](int i) {
        const Cell& c = cells[i];
        if (c.site >= 0 || c.terrain == Terrain::Water) return false;
        if (target == Housing) return homesAt[i] < 6;
        if (c.residential) return false;
        if (target == Food) return c.terrain == Terrain::Plain || c.terrain == Terrain::Forest;
        return target != Materials || c.terrain == Terrain::Hill;
    };
    // Look at some free places and take the best: good soil, close to people.
    int best = -1;
    double bestScore = -1e9;
    for (int k = 0; k < 120; ++k) {
        int i = rngEconomy.below(static_cast<int>(cells.size()));
        if (settled.empty()) break;
        const int town = settled[rngEconomy.below(static_cast<int>(settled.size()))];
        if (target == Housing) {  // in a town or next to it
            const int dx = rngEconomy.below(3) - 1, dy = rngEconomy.below(3) - 1;
            const int x = std::clamp(town % width + dx, 0, width - 1), y = std::clamp(town / width + dy, 0, height - 1);
            i = y * width + x;
        }
        if (!suits(i)) continue;
        const double score = (target == Food ? cells[i].fertility : 0) - 0.008 * distance(i, town);
        if (score > bestScore) { bestScore = score; best = i; }
    }
    if (best < 0) return -1;

    int slot = -1;
    for (const Site& s : sites)
        if (s.gone()) { slot = s.id; break; }
    if (slot < 0) {
        slot = static_cast<int>(sites.size());
        sites.emplace_back();
    }
    const Account rest = sites[slot].account;  // always empty for a free slot
    Site& s = sites[slot];
    s = Site{};
    s.account = rest;
    s.id = slot;
    s.output = target;
    s.cell = best;
    s.owner = owner;
    s.building = true;
    s.progress = 0;
    s.capacity = target == Housing ? params.homeBuilders : params.siteBuilders;
    s.quality = target == Food ? std::max(0.8, cells[best].fertility) : 1.0;
    if (target == Materials) s.deposit = units(params.mineDeposit);
    cells[best].site = slot;
    return slot;
}

Qty World::projectNeeds(const Site& s, Resource r) const {
    if (!s.building || (r != Materials && r != Goods)) return 0;
    const double full = buildCost(s.output)[r == Materials ? 1 : 2];
    return std::max<Qty>(0, units(full * (1 - s.progress)) + 1 - s.account.stock[r]);
}

int World::usefulBuilders(const Site& s) const {
    const auto need = buildCost(s.output);
    const double ready = std::min({1 - s.progress, toUnits(s.account.stock[Materials]) / need[1], toUnits(s.account.stock[Goods]) / need[2]});
    return std::min(s.capacity, static_cast<int>(std::ceil(ready * need[0] / (14 * 0.7) - 1e-6)));
}

void World::construct(Site& s) {
    double labor = 0;
    int present = 0;
    for (int id : s.workers) {
        Citizen& c = citizens[id];
        if (c.sickUntil > day_) continue;
        labor += effort(c) * skill(c, kBuilder) * commute(c, s.cell);
        ++present;
        ++c.experienceDays;
    }
    monthLabor += present;
    const auto need = buildCost(s.output);
    double done = std::min({labor / need[0], 1 - s.progress, toUnits(s.account.stock[Materials]) / need[1],
                            toUnits(s.account.stock[Goods]) / need[2]});
    if (done <= 0) return;
    for (Resource r : {Materials, Goods}) {
        const Qty q = std::min(s.account.stock[r], units(done * need[r == Materials ? 1 : 2]));
        s.account.stock[r] -= q;
        flows.usedAsInput[r] += q;
        monthInputs[r] += q;
    }
    s.progress += done;
    monthBuilt += done * (need[0] * kBaseWage + need[1] * kBasePrice[Materials] + need[2] * kBasePrice[Goods]);
    if (s.progress >= 0.999) finish(s);
}

void World::finish(Site& s) {
    const std::vector<int> crew = s.workers;
    for (int id : crew) leaveJob(citizens[id], "finished building at site " + std::to_string(s.id));
    s.building = false;
    s.progress = 1;
    s.condition = 1;
    s.idleWeeks = 0;
    s.wantedWorkers = 0;
    if (s.output != Housing) {
        s.capacity = params.siteCapacity[s.output];
        s.outputPerWorker = params.productivity[s.output] * s.quality * 0.7;
        s.expectedDemand = 2 * s.outputPerWorker;
        s.price = marketPrice[s.output];
        if (s.owner >= 0) note(citizens[s.owner], std::string("opened a new site: ") + kResourceNames[s.output]);
        return;
    }
    Home h;
    h.id = static_cast<int>(homes.size());
    h.cell = s.cell;
    h.places = params.homePlaces;
    h.owner = s.owner;
    h.debt = s.debt;
    h.debtRate = s.debtRate;
    h.debtMonths = s.debtMonths;
    h.missedPayments = s.missedPayments;
    h.rent = marketRent;
    homes.push_back(h);
    Home& home = homes.back();
    const Party from{PartyKind::Site, s.id}, to{PartyKind::Home, h.id};
    pay("project closed", s.account, from, home.account, to, s.account.money);
    for (int r = 0; r < kResources; ++r) give("project closed", s.account, from, home.account, to, static_cast<Resource>(r), s.account.stock[r]);
    cells[s.cell].residential = true;
    cells[s.cell].site = -1;
    if (s.owner >= 0) note(citizens[s.owner], "finished home " + std::to_string(h.id));
    const int id = s.id;
    s = Site{};  // the slot is free again
    s.id = id;
    s.output = Housing;
    s.open = false;
}

// ---- wear and repair ------------------------------------------------------

Qty World::repairNeeds(const Site& s) const {
    return s.produces() && s.open ? units((1 - s.condition) * params.siteRepairGoods) : 0;
}
Qty World::repairNeeds(const Home& h) const { return units((1 - h.condition) * params.homeRepairGoods); }

void World::maintain() {
    auto fix = [&](Account& a, double& condition, Qty need, double full) {
        const Qty q = std::min(a.stock[Goods], need);
        if (q <= 0 || full <= 0) return;
        a.stock[Goods] -= q;
        flows.usedAsInput[Goods] += q;
        monthInputs[Goods] += q;
        monthBuilt += toUnits(q) * kBasePrice[Goods];
        condition = std::min(1.0, condition + toUnits(q) / full);
    };
    constexpr double week = static_cast<double>(kWeek) / kYear;
    for (Site& s : sites) {
        if (!s.produces()) continue;
        fix(s.account, s.condition, repairNeeds(s), params.siteRepairGoods);
        s.condition = std::max(0.05, s.condition - params.siteWear * week * (s.workers.empty() ? 0.5 : 1.0));
    }
    const std::vector<int> people = residents();
    for (Home& h : homes) {
        fix(h.account, h.condition, repairNeeds(h), params.homeRepairGoods);
        h.condition = std::max(0.05, h.condition - params.homeWear * week);
    }
    for (int id : living) {
        Citizen& c = citizens[id];
        c.space = c.dwelling < 0 ? 0.0 : std::min(1.0, homes[c.dwelling].places * std::min(1.0, homes[c.dwelling].condition + 0.2) / people[c.dwelling]);
    }
}

// ---- informal economy -----------------------------------------------------

void World::steal() {
    // Some workers take a day's output home. Hunger adds to the temptation.
    for (Site& s : sites) {
        if (!s.produces() || s.output == Materials) continue;
        for (int id : s.workers) {
            Citizen& c = citizens[id];
            const double fed = std::min(c.nutrition, c.hydration);
            if (!rngSocial.chance(params.theftChance * (1 - c.mind.altruism) * (1 - c.mind.trust) * (1 + 2 * (1 - fed)))) continue;
            const Qty q = std::min(s.account.stock[s.output], units(s.outputPerWorker));
            give("theft", s.account, {PartyKind::Site, s.id}, c.account, {PartyKind::Citizen, id}, s.output, q);
            if (q > 0 && s.owner >= 0 && s.owner != id) remember(citizens[s.owner], Memory::Robbed, 0.05);
            monthStolen += toUnits(q) * kBasePrice[s.output];
        }
    }
}

void World::barter() {
    constexpr std::array<Resource, 4> kinds{Food, Water, Energy, Goods};
    const std::vector<double> share = householdShares();
    std::vector<int> people;
    for (int id : living)
        if (citizens[id].guardian < 0) people.push_back(id);
    rngSocial.shuffle(people);
    // What one more unit is worth to this person: less when they have much of it.
    auto days = [&](const Citizen& c, Resource r) {
        const double use = r == Food ? params.foodNeed : r == Water ? params.waterNeed : r == Energy ? params.energyNeed : 0.3;
        return toUnits(c.account.stock[r]) / std::max(0.01, use * share[c.id]);
    };
    auto worth = [&](const Citizen& c, Resource r) {
        return kBasePrice[r] * (r == Goods ? 0.5 + c.mind.ambition : 1.0) / (2 + days(c, r));
    };
    for (size_t i = 0; i + 1 < people.size(); i += 2) {
        Citizen& a = citizens[people[i]];
        Citizen& b = citizens[people[i + 1]];
        Resource x = Food, y = Food;  // a gives x and receives y
        double gain = 1.5;            // both must clearly gain
        for (Resource p : kinds)
            for (Resource q : kinds) {
                if (p == q || days(a, p) < 5 || days(b, q) < 5) continue;
                const double g = worth(a, q) / worth(a, p) * worth(b, p) / worth(b, q);
                if (g > gain) { gain = g; x = p; y = q; }
            }
        if (x == y) continue;
        // The rate lies between what both would accept: units of y for one x.
        const double rate = std::sqrt(worth(a, x) / worth(a, y) * worth(b, x) / worth(b, y));
        const double qx = std::min(toUnits(a.account.stock[x]) * 0.2, toUnits(b.account.stock[y]) * 0.2 / rate);
        give("barter", a.account, {PartyKind::Citizen, a.id}, b.account, {PartyKind::Citizen, b.id}, x, units(qx));
        give("barter", b.account, {PartyKind::Citizen, b.id}, a.account, {PartyKind::Citizen, a.id}, y, units(qx * rate));
        monthBarter += qx * kBasePrice[x] + qx * rate * kBasePrice[y];
    }
}

}  // namespace civ
