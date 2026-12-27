// Private ownership and free prices. No government acts here: every price, wage,
// hiring decision and bankruptcy comes from a business, a worker or a buyer.
#include <algorithm>
#include <cmath>
#include <numeric>

#include "civ/world.hpp"

namespace civ {
namespace {

constexpr std::array<double, kResources> kStartPrice{1.0, 0.15, 0.30, 0.80, 2.50};
constexpr double kStartWage = 2.5;
constexpr Money kMinPrice = 100;  // 0.0001 coin, so integer steps still work

Party who(const Citizen& c) { return {PartyKind::Citizen, c.id}; }
Party who(const Site& s) { return {PartyKind::Site, s.id}; }

class MarketEconomy final : public Economy {
public:
    void start(World& w) override {
        std::vector<int> adults;
        for (Citizen& c : w.citizens)
            if (w.adult(c)) {
                c.account.money = coins(w.params.coinsPerAdult);
                adults.push_back(c.id);
            }
        w.rngEconomy.shuffle(adults);
        const int owners = std::max(1, static_cast<int>(adults.size() * w.rules.ownerFraction));
        for (int r = 0; r < kResources; ++r) w.marketPrice[r] = coins(kStartPrice[r]);
        for (Site& s : w.sites) {
            s.owner = adults[s.id % owners];
            s.account.money = coins(w.params.coinsPerSite);
            s.price = w.marketPrice[s.output];
            s.wage = coins(kStartWage);
            s.wantedWorkers = clampWorkers(s, s.expectedDemand / std::max(0.01, s.outputPerWorker));
        }
        matchJobs(w);
    }

    void weekly(World& w) override {
        payWages(w);
        for (Site& s : w.sites) {
            settleOwner(w, s);
            manage(w, s);
        }
        updatePrices(w);
        matchJobs(w);
        shop(w);
        if (w.day() / kWeek % 4 == 0) foundBusinesses(w);
    }

    void settleEstate(World& w, Citizen& c, const std::vector<int>& heirs) override {
        std::vector<int> to = w.rules.inheritance == Inheritance::Family ? heirs : std::vector<int>{};
        const bool family = !to.empty();
        if (!family)
            for (int id : w.living)
                if (w.adult(w.citizens[id])) to.push_back(id);
        if (!to.empty()) {
            const Money part = c.account.money / static_cast<Money>(to.size());
            for (int id : to) w.pay("inheritance", c.account, who(c), w.citizens[id].account, who(w.citizens[id]), part);
            Citizen& first = w.citizens[to[0]];
            w.pay("inheritance", c.account, who(c), first.account, who(first), c.account.money);
        }
        size_t turn = 0;
        for (Site& s : w.sites) {
            if (s.owner != c.id) continue;
            if (family) s.owner = to[turn++ % to.size()];
            else if (!s.workers.empty()) s.owner = s.workers.front();  // the longest-serving worker takes over
            else { s.owner = -1; s.open = false; }
            if (s.owner >= 0) w.note(w.citizens[s.owner], "took over site " + std::to_string(s.id) + " after a death");
        }
    }

    double ownReward(const World&, const Citizen& c) const override {
        const double work = toCoins(c.weekIncomeWork);
        const double other = toCoins(c.weekIncomeOther) + toCoins(c.account.money) * kWeek / kYear;
        return work + other > 0 ? work / (work + other) : 1.0;  // with nothing, only own work helps
    }
    double commonReward(const World&, const Citizen&) const override { return 0; }

private:
    double unemployment_ = 0;

    // One unit cannot cost more than all the money that exists.
    static Money highestPrice(const World& w) { return std::max(kMinPrice, w.flows.money); }
    static int clampWorkers(const Site& s, double n) {
        return static_cast<int>(std::ceil(std::clamp(n, 0.0, static_cast<double>(s.capacity))));
    }
    static double inputCost(const World& w, Resource r) {  // coins per unit
        double c = 0;
        for (int i = 0; i < kResources; ++i) c += w.params.inputs[r][i] * toCoins(w.marketPrice[i]);
        return c;
    }
    static double basket(const World& w) {  // coins per adult-day of basic needs
        return w.params.foodNeed * toCoins(w.marketPrice[Food]) + w.params.waterNeed * toCoins(w.marketPrice[Water]) +
               w.params.energyNeed * toCoins(w.marketPrice[Energy]);
    }

    void payWages(World& w) {
        for (Site& s : w.sites) {
            const std::vector<int> staff = s.workers;
            if (staff.empty()) continue;
            const Money due = s.wage * kWeek;
            const Money each = std::min(due, s.account.money / static_cast<Money>(staff.size()));
            for (int id : staff) {
                Citizen& c = w.citizens[id];
                w.pay("wage", s.account, who(s), c.account, who(c), each);
                c.weekIncomeWork += each;
                if (each < due / 2) w.leaveJob(c, "quit: wages were not paid");
            }
        }
    }

    // Profit goes out, rescue money comes in, or the business closes.
    void settleOwner(World& w, Site& s) {
        if (s.owner < 0) return;
        Citizen& o = w.citizens[s.owner];
        const Money bill = s.wage * std::max<Money>(1, static_cast<Money>(s.workers.size())) * kMonth;
        const Money inputs = coins(inputCost(w, s.output) * s.expectedDemand * kMonth);
        const Money buffer = bill + inputs;
        if (!s.open) {
            const Money all = s.account.money;
            w.pay("closing payout", s.account, who(s), o.account, who(o), all);
            o.weekIncomeOther += all;
            return;
        }
        if (s.account.money > buffer) {
            const Money profit = (s.account.money - buffer) / 2;
            w.pay("dividend", s.account, who(s), o.account, who(o), profit);
            (o.site == s.id ? o.weekIncomeWork : o.weekIncomeOther) += profit;
        } else if (s.account.money < buffer / 3 && margin(w, s) > 0) {
            w.pay("owner investment", o.account, who(o), s.account, who(s), std::min(o.account.money / 3, buffer / 2));
        }
        s.idleWeeks = s.workers.empty() ? s.idleWeeks + 1 : 0;
        if (s.idleWeeks >= 8) {
            s.open = false;
            w.note(o, "closed site " + std::to_string(s.id));
        }
    }

    static double margin(const World& w, const Site& s) {  // coins per unit
        return toCoins(s.price) - inputCost(w, s.output) - toCoins(s.wage) / std::max(0.01, s.outputPerWorker);
    }

    void manage(World& w, Site& s) {
        const double wanted = toUnits(s.weekSold + s.weekUnmet) / kWeek;
        // Nobody could shop before the first market day, so it says nothing about demand.
        if (w.day() >= kWeek) s.expectedDemand += 0.25 * (wanted - s.expectedDemand);
        const double missed = wanted > 0 ? toUnits(s.weekUnmet) / kWeek / wanted : 0;  // share of buyers' demand
        s.weekSold = s.weekUnmet = s.weekOutput = 0;
        s.weekLabor = 0;
        if (!s.open) return;

        const double stock = toUnits(s.account.stock[s.output]);
        const double demand = std::max(0.01, s.expectedDemand);
        const double days = stock / demand, target = w.rules.targetStockDays;
        const double profit = margin(w, s);

        // Price: up when stock is short, down when it piles up. Selling below cost
        // happens only to clear a very large stock.
        // The distance from the target stock sets the size of the change, both ways.
        const double step = w.rules.priceStep, urgent = w.rules.urgency - 1;
        // Only demand that no seller could meet is urgent. The cheapest seller often
        // sells out while others have plenty; that alone must not make prices jump.
        double change = step * std::clamp((target - days) / target, -3.0, 1.0);
        if (missed > 0) change = std::max(change, 0.0) + step * urgent * missed;
        else if (change < 0 && profit <= 0 && days < target * 3) change = 0;
        s.price = std::clamp(s.price + static_cast<Money>(s.price * change), kMinPrice, highestPrice(w));

        // Wage: up when jobs stay empty and pay for themselves, down when many
        // people look for work or the business loses money.
        const int vacancies = s.wantedWorkers - static_cast<int>(s.workers.size());
        const double wstep = w.rules.wageStep;
        double raise = 0;
        if (vacancies > 0 && profit > 0) {
            const double empty = static_cast<double>(vacancies) / s.wantedWorkers;
            raise = wstep * (1 + urgent * empty * std::min(1.0, profit / toCoins(s.price)));
        }
        else if (profit < 0) raise = -wstep / 2;
        else if (vacancies <= 0 && unemployment_ > 0.08) raise = -wstep / 4;
        s.wage = std::max(kMinPrice, s.wage + static_cast<Money>(s.wage * raise));

        // Staff: enough to meet demand and move the stock to its target. A good
        // margin makes a business produce more, and the larger stock then lowers
        // its price. This is how competition brings prices back toward cost.
        const double greed = 1 + w.rules.expansion * std::clamp(profit / toCoins(s.price), 0.0, 1.0);
        const double output = std::max(0.0, demand * greed + (target * demand - stock) / kMonth);
        int want = clampWorkers(s, output / std::max(0.01, s.outputPerWorker));
        if (profit < 0 && days > target * 0.5) want = std::min(want, std::max(0, static_cast<int>(s.workers.size()) - 1));
        const Money twoWeeks = std::max<Money>(1, s.wage * 2 * kWeek);
        want = static_cast<int>(std::min<Money>(want, s.account.money / twoWeeks));
        if (s.deposit == 0) want = 0;
        s.wantedWorkers = want;
        // One extra worker is tolerated, so staff does not flicker.
        while (static_cast<int>(s.workers.size()) > want + (want > 0 ? 1 : 0))
            w.leaveJob(w.citizens[s.workers.back()], "laid off");
    }

    static void updatePrices(World& w) {
        for (int r = 0; r < kResources; ++r) {
            Money sum = 0;
            int n = 0;
            for (const Site& s : w.sites)
                if (s.output == r && s.open) { sum += s.price; ++n; }
            if (n) w.marketPrice[r] = sum / n;
            else w.marketPrice[r] = std::min(highestPrice(w), w.marketPrice[r] + w.marketPrice[r] / 50);  // nobody sells: buyers offer more
        }
    }

    void matchJobs(World& w) {
        std::vector<int> order = w.living;
        w.rngEconomy.shuffle(order);
        const double need = std::max(1e-6, basket(w));
        int seekers = 0, employed = 0;
        for (int id : order) {
            Citizen& c = w.citizens[id];
            if (!w.canWork(c) || c.guardian >= 0) {
                if (c.site >= 0) w.leaveJob(c, "stopped work: age or health");
                c.joblessDays = 0;
                continue;
            }
            const double savedDays = toCoins(c.account.money) / need;
            const bool rich = savedDays > (w.age(c) >= 65 ? 1 : 10) * kYear;
            if (rich) {
                if (c.site >= 0) w.leaveJob(c, "stopped work: lives on savings");
                c.joblessDays = 0;
                continue;
            }
            // People with savings can wait for a better offer. People without savings
            // take any pay, because no pay is worse.
            const double reserve = need * 1.2 * std::min(1.0, savedDays / 90);
            double best = reserve;
            if (c.site >= 0) {
                const double now = toCoins(w.sites[c.site].wage);
                if (now < reserve * 0.8) w.leaveJob(c, "quit: the wage was too low");
                else if (w.rngEconomy.chance(0.05 + 0.15 * c.traits.ambition)) best = now * 1.1;
                else { ++employed; continue; }
            }
            Site* pick = nullptr;
            for (Site& s : w.sites) {
                if (!s.open || static_cast<int>(s.workers.size()) >= s.wantedWorkers || s.id == c.site) continue;
                const double value = toCoins(s.wage) * std::max(0.6, 1 - 0.008 * w.distance(c.home, s.cell)) *
                                     (c.occupation == s.output ? 1.1 : 1.0);
                if (value > best) { best = value; pick = &s; }
            }
            if (pick) w.hire(c, *pick);
            if (c.site >= 0) ++employed;
            else { c.joblessDays += kWeek; ++seekers; }
        }
        unemployment_ = seekers + employed ? static_cast<double>(seekers) / (seekers + employed) : 0;
    }

    // Buys from the cheapest seller upward. Records demand that stayed unmet.
    static void buy(World& w, Account& a, Party p, Resource r, Qty want, Money budget, Qty weekNeed,
                    const std::vector<int>& sellers) {
        budget = std::min(budget, a.money);
        Money lastPrice = w.marketPrice[r];
        for (int id : sellers) {
            if (want <= 0) return;
            Site& s = w.sites[id];
            lastPrice = s.price;
            const Qty q = std::min({want, s.account.stock[r], budget * kUnit / s.price});
            if (q <= 0) continue;
            const Money m = cost(s.price, q);
            w.trade(a, p, s, r, q, s.price);
            budget -= m;
            want -= q;
        }
        const Qty missing = std::min({want, weekNeed, budget * kUnit / std::max<Money>(1, lastPrice)});
        if (missing <= 0) return;
        std::vector<int> open;
        for (const Site& s : w.sites)
            if (s.output == r && s.open) open.push_back(s.id);
        for (int id : open) w.sites[id].weekUnmet += missing / static_cast<Qty>(open.size());
    }

    static void shop(World& w) {
        std::array<std::vector<int>, kResources> sellers;
        for (const Site& s : w.sites)
            if (s.owner >= 0 && s.account.stock[s.output] > 0) sellers[s.output].push_back(s.id);
        for (auto& v : sellers)
            std::stable_sort(v.begin(), v.end(), [&](int a, int b) { return w.sites[a].price < w.sites[b].price; });

        // Couples share their money.
        for (int id : w.living) {
            Citizen& c = w.citizens[id];
            if (c.spouse < id) continue;
            Citizen& o = w.citizens[c.spouse];
            Citizen& rich = c.account.money > o.account.money ? c : o;
            Citizen& poor = &rich == &c ? o : c;
            w.pay("household share", rich.account, who(rich), poor.account, who(poor), (rich.account.money - poor.account.money) / 2);
        }

        const std::vector<double> share = w.householdShares();
        std::vector<int> buyers;  // citizens as id, businesses as -1 - id
        for (int id : w.living)
            if (w.citizens[id].guardian < 0) buyers.push_back(id);
        for (const Site& s : w.sites)
            if (s.open && s.wantedWorkers > 0) buyers.push_back(-1 - s.id);
        w.rngEconomy.shuffle(buyers);
        for (int b : buyers) {
            if (b >= 0) {
                Citizen& c = w.citizens[b];
                const std::array<std::pair<Resource, double>, 3> basics{
                    {{Water, w.params.waterNeed}, {Food, w.params.foodNeed}, {Energy, w.params.energyNeed}}};
                for (auto [r, need] : basics) {
                    const Qty day = units(need * share[b]);
                    buy(w, c.account, who(c), r, 14 * day - c.account.stock[r], c.account.money, 7 * day, sellers[r]);
                }
                // Comfort: a part of the savings each week; patient people spend less.
                const Money budget = static_cast<Money>(c.account.money * (kWeek / (60 + 240 * c.traits.patience)));
                const Qty goods = budget * kUnit / std::max<Money>(1, w.marketPrice[Goods]);
                buy(w, c.account, who(c), Goods, goods, budget, goods, sellers[Goods]);
            } else {
                Site& s = w.sites[-1 - b];
                const double output = s.wantedWorkers * s.outputPerWorker;
                for (int r = 0; r < kResources; ++r) {
                    const double need = w.params.inputs[s.output][r] * output;
                    if (need <= 0) continue;
                    const Money keep = s.wage * kWeek * static_cast<Money>(s.workers.size());
                    buy(w, s.account, who(s), static_cast<Resource>(r), units(14 * need) - s.account.stock[r],
                        std::max<Money>(0, s.account.money - keep), units(7 * need), sellers[r]);
                }
            }
        }
    }

    // People with savings and nerve take over closed sites that look profitable.
    static void foundBusinesses(World& w) {
        Money wageSum = 0;
        int n = 0;
        for (const Site& s : w.sites)
            if (s.open && !s.workers.empty()) { wageSum += s.wage; ++n; }
        const Money wage = n ? wageSum / n : std::max(kMinPrice, coins(basket(w)));
        std::vector<int> people = w.living;
        w.rngEconomy.shuffle(people);
        for (Site& s : w.sites) {
            if (s.open || s.deposit == 0) continue;
            const double nominal = w.params.productivity[s.output] * s.quality * 0.7;
            const double profit = toCoins(w.marketPrice[s.output]) - inputCost(w, s.output) - toCoins(wage) / nominal;
            if (profit <= 0) continue;
            const Money capital = wage * kMonth * 2 + coins(inputCost(w, s.output) * nominal * 2 * kMonth);
            for (int id : people) {
                Citizen& c = w.citizens[id];
                if (!w.canWork(c) || c.guardian >= 0 || c.account.money < capital * 3 / 2) continue;
                if (!w.rngEconomy.chance(c.traits.risk * c.traits.ambition)) continue;
                if (s.owner >= 0 && s.owner != id) {
                    Citizen& old = w.citizens[s.owner];
                    w.pay("site purchase", c.account, who(c), old.account, who(old), capital / 10);
                }
                w.pay("founding capital", c.account, who(c), s.account, who(s), capital);
                s.owner = id;
                s.open = true;
                s.idleWeeks = 0;
                s.price = w.marketPrice[s.output];
                s.wage = wage;
                s.outputPerWorker = nominal;
                s.expectedDemand = 2 * nominal;
                s.wantedWorkers = std::min(2, s.capacity);
                w.note(c, std::string("founded a business: ") + kResourceNames[s.output] + ", site " + std::to_string(s.id));
                break;
            }
        }
    }
};

}  // namespace

std::unique_ptr<Economy> makeMarketEconomy() { return std::make_unique<MarketEconomy>(); }

}  // namespace civ
