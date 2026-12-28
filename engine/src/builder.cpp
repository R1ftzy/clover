// Builds the starting world. It reads only the seed and the shared parameters,
// never the rules, so both worlds start with the same land, people and stocks.
#include <algorithm>
#include <cmath>

#include "builder.hpp"

namespace civ {
namespace {

std::string makeName(Rng& rng) {
    static const char* first[] = {"Ada", "Bela", "Caro", "Dina", "Emre", "Fara", "Gita", "Hugo", "Ines", "Joss",
                                  "Kavi", "Lena", "Milo", "Nora", "Omar", "Pia", "Quin", "Rosa", "Sami", "Tara",
                                  "Uma", "Vera", "Wim", "Xena", "Yuri", "Zola"};
    static const char* a[] = {"Al", "Bor", "Cas", "Del", "Fen", "Gar", "Hol", "Kel", "Lor", "Mar", "Nor", "Ost",
                              "Per", "Ros", "Sil", "Tor", "Ver", "Wen"};
    static const char* b[] = {"an", "berg", "da", "er", "ford", "in", "ley", "mond", "o", "sen", "ton", "vik"};
    std::string s = first[rng.below(26)];
    s += ' ';
    s += a[rng.below(18)];
    return s + b[rng.below(12)];
}

}  // namespace

Citizen WorldBuilder::person(World& w, Rng& rng) {
    Citizen c;
    c.id = static_cast<int>(w.citizens.size());
    c.name = makeName(rng);
    c.sex = rng.chance(0.5) ? Sex::Female : Sex::Male;
    c.traits = {rng.trait(), rng.trait(), rng.trait(), rng.trait(), rng.trait(), rng.trait(), rng.trait()};
    c.mind = c.traits;
    c.education = rng.trait();
    // One draw per statement: the order inside one expression is up to the compiler.
    c.desiredChildren = 1 + rng.below(3);
    c.desiredChildren += rng.below(4);  // 1..6, mean 3.5
    return c;
}

void WorldBuilder::land(World& w, Rng& rng) {
    const double scale = std::sqrt(w.params.population / 100.0);
    w.width = std::clamp(static_cast<int>(40 * scale), 40, 200);
    w.height = std::clamp(static_cast<int>(24 * scale), 24, 120);
    const int gw = w.width / 6 + 2, gh = w.height / 6 + 2;
    std::vector<double> height(gw * gh), rain(gw * gh);
    for (double& x : height) x = rng.uniform();
    for (double& x : rain) x = rng.uniform();
    auto sample = [&](const std::vector<double>& g, int x, int y) {
        const double fx = x / 6.0, fy = y / 6.0;
        const int ix = static_cast<int>(fx), iy = static_cast<int>(fy);
        const double u = fx - ix, v = fy - iy;
        return (g[iy * gw + ix] * (1 - u) + g[iy * gw + ix + 1] * u) * (1 - v) +
               (g[(iy + 1) * gw + ix] * (1 - u) + g[(iy + 1) * gw + ix + 1] * u) * v;
    };
    w.cells.resize(w.width * w.height);
    for (int y = 0; y < w.height; ++y)
        for (int x = 0; x < w.width; ++x) {
            Cell& c = w.cells[y * w.width + x];
            const double h = sample(height, x, y), r = sample(rain, x, y);
            c.terrain = h < 0.28 ? Terrain::Water : h > 0.68 ? Terrain::Hill : r > 0.58 ? Terrain::Forest : Terrain::Plain;
            c.fertility = c.terrain == Terrain::Water ? 0 : 0.8 + 0.4 * r;
        }
}

void WorldBuilder::places(World& w, Rng& rng) {
    const Params& p = w.params;
    auto freeCell = [&](auto&& good) {
        for (int tries = 0; tries < 400; ++tries) {
            const int i = rng.below(static_cast<int>(w.cells.size()));
            const Cell& c = w.cells[i];
            if (c.site < 0 && !c.residential && c.terrain != Terrain::Water && good(c)) return i;
        }
        for (int i = 0; i < static_cast<int>(w.cells.size()); ++i)
            if (w.cells[i].site < 0 && !w.cells[i].residential) return i;
        return 0;
    };
    // Homes: a few settlements, so distance to work matters.
    const int towns = std::max(3, p.population / 60);
    for (int t = 0; t < towns; ++t) {
        const int centre = freeCell([](const Cell& c) { return c.terrain == Terrain::Plain; });
        for (int k = 0; k < 8; ++k) {
            const int x = std::clamp(centre % w.width + rng.below(4) - 1, 0, w.width - 1);
            const int y = std::clamp(centre / w.width + rng.below(4) - 1, 0, w.height - 1);
            Cell& c = w.cells[y * w.width + x];
            if (c.terrain != Terrain::Water) c.residential = true;
        }
        w.cells[centre].residential = true;
    }
    for (int r = 0; r < kResources; ++r) {
        const int count = std::max(1, (p.sitesPer100[r] * p.population + 99) / 100);
        for (int k = 0; k < count; ++k) {
            Site s;
            s.id = static_cast<int>(w.sites.size());
            s.output = static_cast<Resource>(r);
            s.cell = freeCell([&](const Cell& c) {
                return r == Food ? c.terrain == Terrain::Plain : r == Materials ? c.terrain == Terrain::Hill : true;
            });
            s.capacity = p.siteCapacity[r];
            s.quality = r == Food ? std::max(0.8, w.cells[s.cell].fertility) : rng.uniform(0.9, 1.1);
            if (r == Materials) s.deposit = units(p.mineDeposit);
            s.outputPerWorker = p.productivity[r] * 0.7;
            w.cells[s.cell].site = s.id;
            w.sites.push_back(std::move(s));
        }
    }
}

void WorldBuilder::people(World& w, Rng& rng) {
    std::vector<int> homes;
    for (int i = 0; i < static_cast<int>(w.cells.size()); ++i)
        if (w.cells[i].residential) homes.push_back(i);
    const int n = w.params.population, adults = n * 65 / 100;
    for (int i = 0; i < adults; ++i) {
        Citizen c = person(w, rng);
        // More young adults than old ones: the smaller of two draws.
        const double u = std::min(rng.uniform(), rng.uniform());
        c.birthDay = -static_cast<int>((18 + u * 55) * kYear) - rng.below(kYear);
        c.sex = i % 2 ? Sex::Male : Sex::Female;
        c.home = homes[rng.below(static_cast<int>(homes.size()))];
        c.experienceDays = rng.below(1080);
        w.citizens.push_back(std::move(c));
    }
    std::vector<int> mothers;
    for (int i = 0; i + 1 < adults; i += 2) {
        Citizen& f = w.citizens[i];
        if (!rng.chance(0.75)) continue;
        // Best age match among a few single men.
        int best = -1;
        for (int k = 0; k < 12; ++k) {
            const int j = 1 + 2 * rng.below(adults / 2);
            if (w.citizens[j].spouse >= 0) continue;
            if (best < 0 || std::abs(w.citizens[j].birthDay - f.birthDay) < std::abs(w.citizens[best].birthDay - f.birthDay))
                best = j;
        }
        if (best < 0) continue;
        f.spouse = best;
        w.citizens[best].spouse = i;
        w.citizens[best].home = f.home;
        mothers.push_back(i);
    }
    for (int i = adults; i < n; ++i) {
        Citizen c = person(w, rng);
        const int age = rng.below(16 * kYear);
        c.birthDay = -age;
        int m = -1;
        for (int k = 0; k < 40 && !mothers.empty(); ++k) {
            const int j = mothers[rng.below(static_cast<int>(mothers.size()))];
            const int at = (-w.citizens[j].birthDay - age) / kYear;
            if (at >= 18 && at <= 42 && w.citizens[j].children.size() < 5) { m = j; break; }
        }
        if (m >= 0) {
            Citizen& mum = w.citizens[m];
            c.mother = m;
            c.father = mum.spouse;
            c.home = mum.home;
            mum.children.push_back(c.id);
            w.citizens[mum.spouse].children.push_back(c.id);
            c.guardian = m;
        } else {
            c.guardian = rng.below(adults);
            c.home = w.citizens[c.guardian].home;
        }
        w.citizens.push_back(std::move(c));
    }
    for (Citizen& c : w.citizens) w.living.push_back(c.id);
}

void WorldBuilder::stocks(World& w) {
    const Params& p = w.params;
    // Half of the starting stock is in pantries, half at the producing sites.
    std::array<double, kResources> need{};
    for (Citizen& c : w.citizens) {
        for (Resource r : {Food, Water, Energy}) {
            need[r] += toUnits(w.dailyNeed(c, r));
            w.pantryOwner(c).account.stock[r] += static_cast<Qty>(w.dailyNeed(c, r) * p.initialStockDays / 2);
        }
        need[Goods] += 0.1;
    }
    need[Water] += need[Food] * p.inputs[Food][Water];
    need[Materials] = need[Goods] * p.inputs[Goods][Materials] + need[Energy] * p.inputs[Energy][Materials];
    std::array<int, kResources> count{};
    for (const Site& s : w.sites) ++count[s.output];
    for (Site& s : w.sites) {
        const double daily = need[s.output] / count[s.output];
        s.expectedDemand = daily;
        s.account.stock[s.output] = units(daily * p.initialStockDays / 2);
        for (int r = 0; r < kResources; ++r)
            s.account.stock[r] += units(daily * p.inputs[s.output][r] * 14);
    }
}

void WorldBuilder::homes(World& w) {
    // Families get a home each; people who live alone share with one other.
    int open = -1;
    for (const Household& h : w.households()) {
        const bool alone = h.members.size() == 1;
        int id = alone ? open : -1;
        if (id < 0) {
            Home home;
            id = home.id = static_cast<int>(w.homes.size());
            home.cell = w.citizens[h.leader].home;
            home.places = w.params.homePlaces;
            w.homes.push_back(home);
            if (alone) open = id;
        } else {
            open = -1;
        }
        for (int m : h.members) {
            w.citizens[m].dwelling = id;
            w.citizens[m].home = w.homes[id].cell;
        }
    }
}

void WorldBuilder::build(World& w, std::uint64_t seed) {
    Rng rng(seed, 1);
    land(w, rng);
    places(w, rng);
    people(w, rng);
    homes(w);
    stocks(w);
}

}  // namespace civ
