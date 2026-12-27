// Collective ownership and a production plan. There is no money. The planner sees
// only reports (with errors) and the common store, and plans once per period, so
// it can be late or wrong. Rations are equal per need.
#include <algorithm>
#include <cmath>

#include "civ/world.hpp"

namespace civ {
namespace {

constexpr Party kStore{PartyKind::Store, 0};
// The order in which scarce labor is given out.
constexpr std::array<Resource, kResources> kPriority{Water, Food, Energy, Materials, Goods};

class PlannedEconomy final : public Economy {
public:
    void start(World& w) override {
        for (Site& s : w.sites) deliver(w, s);
        plan(w);
        assign(w);
    }

    void weekly(World& w) override {
        for (Site& s : w.sites) {
            deliver(w, s);
            s.weekLabor = 0;
            s.weekOutput = 0;
        }
        if (w.day() - lastPlan_ >= w.rules.planPeriodDays) plan(w);
        assign(w);
        ration(w);
        supplySites(w);
    }

    // No money and no private businesses, so nothing is left to settle.
    void settleEstate(World&, Citizen&, const std::vector<int>&) override {}

    // Rations do not depend on work; all output is shared.
    double ownReward(const World&, const Citizen&) const override { return 0; }
    double commonReward(const World&, const Citizen&) const override { return 1; }

private:
    std::array<int, kResources> target_{};
    int lastPlan_ = 0;

    static void deliver(World& w, Site& s) {
        w.give("delivery", s.account, {PartyKind::Site, s.id}, w.store, kStore, s.output, s.account.stock[s.output]);
    }

    static bool available(const World& w, const Citizen& c) {
        return w.canWork(c) && c.guardian < 0 && w.age(c) < 65 && c.motivation >= 0.25;
    }

    void plan(World& w) {
        lastPlan_ = w.day();
        const Params& p = w.params;
        // Reported output per worker: the true average with an error.
        std::array<double, kResources> perWorker{};
        std::array<int, kResources> room{}, count{};
        for (const Site& s : w.sites) {
            if (s.deposit == 0) continue;
            perWorker[s.output] += s.outputPerWorker;
            room[s.output] += s.capacity;
            ++count[s.output];
        }
        for (int r = 0; r < kResources; ++r) {
            const double error = w.rngEconomy.uniform(-w.rules.planReportNoise, w.rules.planReportNoise);
            perWorker[r] = count[r] ? std::max(0.01, perWorker[r] / count[r] * (1 + error)) : 0.01;
        }
        // A sector without sites, or without an input that cannot be made, gets nobody.
        std::array<bool, kResources> possible{};
        for (int r = 0; r < kResources; ++r) possible[r] = count[r] > 0;
        for (int round = 0; round < kResources; ++round)
            for (int out = 0; out < kResources; ++out)
                for (int in = 0; in < kResources; ++in)
                    if (p.inputs[out][in] > 0 && !possible[in] && w.store.stock[in] <= 0) possible[out] = false;
        std::array<double, kResources> people{};  // daily household need
        double shares = 0;
        for (int id : w.living) {
            const Citizen& c = w.citizens[id];
            shares += w.needShare(c);
            for (Resource r : {Food, Water, Energy}) people[r] += toUnits(w.dailyNeed(c, r));
        }
        int workforce = 0;
        for (int id : w.living) workforce += available(w, w.citizens[id]);

        // Workers per sector for a goods target g, with the inputs each sector needs.
        auto staff = [&](double g) {
            std::array<double, kResources> flow = people, make{};
            flow[Goods] = g;
            for (int round = 0; round < 8; ++round) {
                for (int r = 0; r < kResources; ++r) {
                    // Close the gap to the reserve over 60 days.
                    const double gap = (w.rules.planReserveDays * flow[r] - toUnits(w.store.stock[r])) / 60;
                    make[r] = possible[r] ? std::max(0.0, flow[r] + gap) : 0.0;
                }
                if (possible[Food]) make[Food] += toUnits(w.store.stock[Food]) * p.foodSpoilPerWeek / kWeek;
                flow = people;
                flow[Goods] = g;
                for (int out = 0; out < kResources; ++out)
                    for (int in = 0; in < kResources; ++in) flow[in] += make[out] * p.inputs[out][in];
            }
            std::array<double, kResources> n{};
            for (int r = 0; r < kResources; ++r) n[r] = make[r] / perWorker[r];
            return n;
        };
        auto total = [](const std::array<double, kResources>& n) {
            double t = 0;
            for (double x : n) t += x;
            return t;
        };
        // The largest goods target that the workforce can carry (bisection).
        double lo = 0, hi = w.rules.planMaxGoodsPerDay * shares;
        if (total(staff(hi)) <= workforce) lo = hi;
        else
            for (int i = 0; i < 30; ++i) {
                const double mid = (lo + hi) / 2;
                (total(staff(mid)) <= workforce ? lo : hi) = mid;
            }
        const auto n = staff(lo);
        for (int r = 0; r < kResources; ++r) target_[r] = std::min(room[r], static_cast<int>(std::ceil(n[r])));
    }

    void assign(World& w) {
        std::array<int, kResources> have{};
        for (int id : w.living) {
            Citizen& c = w.citizens[id];
            if (c.site >= 0 && !available(w, c)) w.leaveJob(c, "stopped work: age, health or no will to work");
        }
        for (Site& s : w.sites) {
            while (s.deposit == 0 && !s.workers.empty()) w.leaveJob(w.citizens[s.workers.back()], "released: the mine is empty");
            have[s.output] += static_cast<int>(s.workers.size());
        }
        for (int r = 0; r < kResources; ++r)
            for (; have[r] > target_[r]; --have[r]) {
                Site* fullest = nullptr;
                for (Site& s : w.sites)
                    if (s.output == r && (!fullest || s.workers.size() > fullest->workers.size())) fullest = &s;
                w.leaveJob(w.citizens[fullest->workers.back()], "released by the plan");
            }
        std::vector<int> pool;
        for (int id : w.living)
            if (w.citizens[id].site < 0 && available(w, w.citizens[id])) pool.push_back(id);
        w.rngEconomy.shuffle(pool);
        for (Resource r : kPriority)
            for (; have[r] < target_[r] && !pool.empty(); ++have[r]) {
                Site* site = nullptr;
                for (Site& s : w.sites)
                    if (s.output == r && s.deposit != 0 && static_cast<int>(s.workers.size()) < s.capacity &&
                        (!site || s.workers.size() < site->workers.size()))
                        site = &s;
                if (!site) break;
                // Somebody who knows the sector, otherwise the first in line.
                size_t pick = 0;
                for (size_t i = 0; i < pool.size(); ++i)
                    if (w.citizens[pool[i]].occupation == r) { pick = i; break; }
                w.hire(w.citizens[pool[pick]], *site);
                pool.erase(pool.begin() + static_cast<std::ptrdiff_t>(pick));
            }
        for (int id : w.living) {
            Citizen& c = w.citizens[id];
            c.joblessDays = c.site < 0 && available(w, c) ? c.joblessDays + kWeek : 0;
        }
        for (Site& s : w.sites) s.wantedWorkers = static_cast<int>(s.workers.size());
    }

    // Everybody gets the same part of what they need.
    static void share(World& w, Resource r, const std::vector<std::pair<int, Qty>>& wants, bool toSites, Qty limit) {
        Qty total = 0;
        for (auto& [id, q] : wants) total += q;
        const Qty have = std::min(limit, w.store.stock[r]);
        if (total <= 0 || have <= 0) return;
        for (auto& [id, q] : wants) {
            const Qty part = have >= total ? q : static_cast<Qty>(static_cast<double>(q) / total * have);
            Account& to = toSites ? w.sites[id].account : w.citizens[id].account;
            w.give(toSites ? "plan supply" : "ration", w.store, kStore, to,
                   {toSites ? PartyKind::Site : PartyKind::Citizen, id}, r, part);
        }
    }

    static void ration(World& w) {
        const std::vector<double> shares = w.householdShares();
        const std::array<std::pair<Resource, double>, 3> basics{
            {{Water, w.params.waterNeed}, {Food, w.params.foodNeed}, {Energy, w.params.energyNeed}}};
        for (auto [r, need] : basics) {
            std::vector<std::pair<int, Qty>> wants;
            for (int id : w.living)
                if (w.citizens[id].guardian < 0)
                    wants.push_back({id, std::max<Qty>(0, units(14 * need * shares[id]) - w.citizens[id].account.stock[r])});
            share(w, r, wants, false, w.store.stock[r]);
        }
        std::vector<std::pair<int, Qty>> goods;
        for (int id : w.living)
            if (w.citizens[id].guardian < 0) goods.push_back({id, units(1000 * shares[id])});
        share(w, Goods, goods, false, w.store.stock[Goods] / 4);
    }

    static void supplySites(World& w) {
        for (int r = 0; r < kResources; ++r) {
            std::vector<std::pair<int, Qty>> wants;
            for (const Site& s : w.sites) {
                const double need = w.params.inputs[s.output][r] * s.outputPerWorker * static_cast<double>(s.workers.size());
                const Qty q = units(14 * need) - s.account.stock[r];
                if (need > 0 && q > 0) wants.push_back({s.id, q});
            }
            share(w, static_cast<Resource>(r), wants, true, w.store.stock[r]);
        }
    }
};

}  // namespace

std::unique_ptr<Economy> makePlannedEconomy() { return std::make_unique<PlannedEconomy>(); }

}  // namespace civ
