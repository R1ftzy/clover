// Private ownership and free prices. No government acts here: every price, wage,
// hiring decision and bankruptcy comes from a business, a worker or a buyer.
#include <algorithm>
#include <cmath>
#include <numeric>

#include "civ/world.hpp"
#include "prices.hpp"

namespace civ {
namespace {

constexpr Money kMinPrice = 100;  // 0.0001 coin, so integer steps still work

Party who(const Citizen& c) { return {PartyKind::Citizen, c.id}; }
Party who(const Site& s) { return {PartyKind::Site, s.id}; }
Party who(const Home& h) { return {PartyKind::Home, h.id}; }
// Demand below this part of one worker's output is too small to raise a price.
constexpr double kThinDemand = 0.1;
constexpr Party kBank{PartyKind::Bank, 0};
constexpr Party kTreasury{PartyKind::Store, 0};
constexpr double kPeriod = 28.0 / kYear;  // rent, interest and investment run every four weeks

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
        for (int r = 0; r < kResources; ++r) w.marketPrice[r] = coins(kBasePrice[r]);
        for (Site& s : w.sites) {
            s.owner = adults[s.id % owners];
            s.account.money = coins(w.params.coinsPerSite);
            s.price = w.marketPrice[s.output];
            s.wage = coins(kBaseWage);
            s.wantedWorkers = clampWorkers(s, s.expectedDemand / std::max(0.01, s.outputPerWorker));
        }
        // Half of the families own their home. The others rent from business owners.
        w.bank.rate = w.rules.startRate;
        for (Home& h : w.homes) h.rent = kCoin;
        std::vector<char> taken(w.homes.size(), 0);
        for (const Household& f : w.households()) {
            const int d = w.citizens[f.leader].dwelling;
            if (taken[d]) continue;
            taken[d] = 1;
            w.homes[d].owner = w.rngEconomy.chance(0.5) ? f.leader : adults[w.rngEconomy.below(owners)];
        }
        matchJobs(w);
    }

    void weekly(World& w) override {
        payWages(w);
        for (Site& s : w.sites) {
            if (s.building) {
                manageProject(w, s);
            } else if (s.produces()) {
                settleOwner(w, s);
                manage(w, s);
            }
        }
        updatePrices(w);
        if (w.day() / kWeek % 4 == 0) {
            serviceDebts(w);
            housing(w);
            foundBusinesses(w);
            invest(w);
            support(w);
        }
        matchJobs(w);
        shareMoney(w);
        saveAndWithdraw(w);
        shop(w);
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
            // The claim on the bank changes hands; the cash stays there.
            const Money claim = c.deposit / static_cast<Money>(to.size());
            for (int id : to) w.citizens[id].deposit += claim;
            first.deposit += c.deposit - claim * static_cast<Money>(to.size());
            c.deposit = 0;
        }
        size_t turn = 0;
        for (Site& s : w.sites) {
            if (s.owner != c.id) continue;
            if (s.building && !family) { s.owner = -1; continue; }  // another investor can take it over
            if (family) s.owner = to[turn++ % to.size()];
            else if (!s.workers.empty()) s.owner = s.workers.front();  // the longest-serving worker takes over
            else { s.owner = -1; s.open = false; }
            if (s.owner >= 0) w.note(w.citizens[s.owner], "took over site " + std::to_string(s.id) + " after a death");
        }
        const std::vector<int> adults = family ? std::vector<int>{} : to;
        for (Home& h : w.homes) {
            if (h.owner != c.id) continue;
            if (family) h.owner = to[turn++ % to.size()];
            else {
                h.owner = -1;  // the people who live there get it, otherwise it is for sale
                for (int id : adults)
                    if (w.citizens[id].dwelling == h.id) { h.owner = id; break; }
            }
        }
    }

    double ownReward(const World&, const Citizen& c) const override {
        const double work = toCoins(c.weekIncomeWork);
        const double other = toCoins(c.weekIncomeOther) + toCoins(funds(c)) * kWeek / kYear;
        return work + other > 0 ? work / (work + other) : 1.0;  // with nothing, only own work helps
    }
    double commonReward(const World&, const Citizen&) const override { return 0; }

private:
    double unemployment_ = 0;
    std::array<Qty, kResources> unserved_{};  // paid demand last week for things nobody sells
    int unhoused_ = 0;   // households that look for a home and found none
    int wouldRent_ = 0;  // those of them who could pay the usual rent

    static Money funds(const Citizen& c) { return c.account.money + c.deposit; }

    static Money withdraw(World& w, Citizen& c, Money amount) {
        const Money q = std::min({amount, c.deposit, w.bank.account.money});
        if (q <= 0) return 0;
        w.pay("withdrawal", w.bank.account, kBank, c.account, who(c), q);
        c.deposit -= q;
        w.bank.deposits -= q;
        return q;
    }
    // Pays from cash first, then from savings. Returns what was really paid.
    static Money spend(World& w, const char* kind, Citizen& c, Account& to, Party toId, Money amount) {
        if (c.account.money < amount) withdraw(w, c, amount - c.account.money);
        const Money q = std::max<Money>(0, std::min(amount, c.account.money));
        w.pay(kind, c.account, who(c), to, toId, q);
        return q;
    }
    static Money income(World& w, const char* kind, Account& from, Party fromId, Citizen& c, Money amount) {
        amount = std::min(amount, from.money);
        const Money tax = static_cast<Money>(static_cast<double>(amount) * w.rules.taxRate);
        w.pay("tax", from, fromId, w.store, kTreasury, tax);
        w.pay(kind, from, fromId, c.account, who(c), amount - tax);
        return amount - tax;
    }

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
    // Mines have a choice: buy energy, or work by hand with a lower output.
    static bool handIsCheaper(const World& w, Resource r, double wagePerUnit) {
        const double h = w.params.handMining;
        return r == Materials && h > 0 && wagePerUnit / h < wagePerUnit + inputCost(w, r);
    }
    static double unitCost(const World& w, Resource r, double wagePerUnit) {
        return handIsCheaper(w, r, wagePerUnit) ? wagePerUnit / w.params.handMining : wagePerUnit + inputCost(w, r);
    }
    static double basket(const World& w) {  // coins per adult-day of basic needs
        return w.params.foodNeed * toCoins(w.marketPrice[Food]) + w.params.waterNeed * toCoins(w.marketPrice[Water]) +
               w.params.energyNeed * toCoins(w.marketPrice[Energy]);
    }

    static Money meanWage(const World& w) {
        Money sum = 0;
        int n = 0;
        for (const Site& s : w.sites)
            if (s.open && !s.workers.empty()) { sum += s.wage; ++n; }
        return n ? sum / n : std::max(kMinPrice, coins(basket(w)));
    }
    static double meanRent(const World& w) { return toCoins(w.marketRent); }
    // A part of the savings each week; patient people spend less.
    static Money comfortBudget(const Citizen& c) {
        return static_cast<Money>(static_cast<double>(funds(c)) * (kWeek / (60 + 240 * c.mind.patience)));
    }

    // ---- bank ---------------------------------------------------------------

    static void shareMoney(World& w) {
        for (int id : w.living) {
            Citizen& c = w.citizens[id];
            if (c.spouse < id) continue;
            Citizen& o = w.citizens[c.spouse];
            Citizen& rich = c.account.money > o.account.money ? c : o;
            Citizen& poor = &rich == &c ? o : c;
            w.pay("household share", rich.account, who(rich), poor.account, who(poor), (rich.account.money - poor.account.money) / 2);
            const Money both = c.deposit + o.deposit;
            c.deposit = both / 2;
            o.deposit = both - both / 2;
        }
    }

    // People keep cash for about three weeks of basic needs and bring the rest to the bank.
    static void saveAndWithdraw(World& w) {
        const std::vector<double> share = w.householdShares();
        const double day = basket(w) + meanRent(w) / 28;
        for (int id : w.living) {
            Citizen& c = w.citizens[id];
            if (c.guardian >= 0) continue;
            const Money target = coins(day * 21 * share[id]) + comfortBudget(c);
            if (c.account.money < target) withdraw(w, c, target - c.account.money);
            const Money extra = c.account.money - target * 3 / 2;
            if (extra <= 0) continue;
            w.pay("deposit", c.account, who(c), w.bank.account, kBank, extra);
            c.deposit += extra;
            w.bank.deposits += extra;
        }
    }

    static bool canLend(const World& w, Money amount) {
        return toCoins(w.bank.account.money - amount) >= w.rules.reserveRatio * toCoins(w.bank.deposits) && amount > 0;
    }

    // Works for a Site and for a Home: both carry their own loan.
    template <class Property>
    static void lend(World& w, Property& p, Money amount) {
        w.pay("loan", w.bank.account, kBank, p.account, who(p), amount);
        p.debt = amount;
        p.debtRate = w.bank.rate;
        p.debtMonths = w.rules.loanYears * 13;  // payments, one per four weeks
        p.missedPayments = 0;
        w.bank.loans += amount;
    }

    template <class Property>
    static void repay(World& w, Property& p, Money worth) {
        if (p.debt <= 0) return;
        const Money interest = static_cast<Money>(static_cast<double>(p.debt) * p.debtRate * kPeriod);
        p.debt += interest;
        w.bank.loans += interest;
        const Money due = std::min(p.debt, p.debt / std::max(1, p.debtMonths) + interest + 1);
        p.debtMonths = std::max(1, p.debtMonths - 1);
        Money paid = 0;
        auto settlePart = [&](Money q) {
            p.debt -= q;
            w.bank.loans -= q;
            paid += q;
        };
        const Money own = std::min(due, p.account.money);
        w.pay("loan payment", p.account, who(p), w.bank.account, kBank, own);
        settlePart(own);
        if (paid < due && p.owner >= 0) settlePart(spend(w, "loan payment", w.citizens[p.owner], w.bank.account, kBank, due - paid));
        p.missedPayments = paid < due ? p.missedPayments + 1 : 0;
        if (p.owner >= 0 && p.missedPayments < 3) return;

        // Default: the bank takes the cash, sells the property and loses the rest.
        const Money cash = std::min(p.debt, p.account.money);
        w.pay("seized", p.account, who(p), w.bank.account, kBank, cash);
        settlePart(cash);
        if (p.owner >= 0) { w.note(w.citizens[p.owner], "lost a property to the bank"); w.remember(w.citizens[p.owner], Memory::LostSavings, 0.4); }
        int buyer = -1;
        for (int id : w.living)
            if (id != p.owner && w.adult(w.citizens[id]) && (buyer < 0 || funds(w.citizens[id]) > funds(w.citizens[buyer]))) buyer = id;
        p.owner = -1;
        const Money price = std::min(p.debt, worth / 2);
        if (buyer >= 0 && price > 0 && funds(w.citizens[buyer]) >= price * 2) {
            const Money q = spend(w, "foreclosure sale", w.citizens[buyer], w.bank.account, kBank, price);
            settlePart(q);
            if (q == price) {
                p.owner = buyer;
                w.note(w.citizens[buyer], "bought a property from the bank");
            }
        }
        w.bank.loans -= p.debt;  // the loss
        p.debt = 0;
        p.debtMonths = p.missedPayments = 0;
    }

    static Money projectValue(const World& w, Resource target) {
        const auto need = w.buildCost(target);
        return coins(need[0] / 0.7 * toCoins(meanWage(w)) + need[1] * toCoins(w.marketPrice[Materials]) +
                     need[2] * toCoins(w.marketPrice[Goods]));
    }

    static void serviceDebts(World& w) {
        const Money site = projectValue(w, Food), home = projectValue(w, Housing);
        for (Site& s : w.sites) {
            if (s.gone()) continue;
            repay(w, s, static_cast<Money>(static_cast<double>(site) * s.condition * s.progress));
            if (s.owner < 0 && s.open && !s.building) {  // seized and not sold
                while (!s.workers.empty()) w.leaveJob(w.citizens[s.workers.back()], "laid off: the bank closed the site");
                s.open = false;
            }
        }
        for (Home& h : w.homes) repay(w, h, static_cast<Money>(static_cast<double>(home) * h.condition));

        Bank& b = w.bank;
        // Savers get half of the loan rate, paid from what borrowers pay.
        const double save = b.rate * 0.5 * kPeriod * (b.deposits > 0 ? std::min(1.0, toCoins(b.loans) / toCoins(b.deposits)) : 0);
        scaleDeposits(w, 1 + save);
        const Money equity = b.account.money + b.loans - b.deposits;
        if (equity < 0) {
            // The bank is broke. Every saver loses the same part.
            scaleDeposits(w, toCoins(b.account.money + b.loans) / toCoins(b.deposits));
            ++b.failures;
            ++w.monthBankFailures;
            for (int id : w.living)
                if (w.citizens[id].deposit > 0) {
                    w.note(w.citizens[id], "lost savings when the bank failed");
                    w.remember(w.citizens[id], Memory::LostSavings, 0.5);
                }
        } else if (b.deposits > 0 && equity > b.deposits / 10) {
            scaleDeposits(w, 1 + 0.25 * (toCoins(equity) / toCoins(b.deposits) - 0.1));  // the savers own the bank
        }
        const double reserves = b.deposits > 0 ? toCoins(b.account.money) / toCoins(b.deposits) : 1;
        if (reserves < w.rules.reserveRatio * 1.5) b.rate *= 1.1;
        else if (reserves > 0.5) b.rate *= 0.95;
        b.rate = std::clamp(b.rate, 0.01, 0.25);
    }

    static void scaleDeposits(World& w, double factor) {
        Money sum = 0;
        for (Citizen& c : w.citizens) {
            if (c.deposit <= 0) continue;
            c.deposit = static_cast<Money>(static_cast<double>(c.deposit) * factor);
            sum += c.deposit;
        }
        w.bank.deposits = sum;
    }

    // ---- homes --------------------------------------------------------------

    void housing(World& w) {
        const std::vector<Household> families = w.households();
        // Rent. Owners and their close family live for free.
        std::vector<char> tenants(w.homes.size(), 0), late(w.homes.size(), 0);
        for (const Household& f : families) {
            Citizen& a = w.citizens[f.leader];
            if (a.dwelling < 0) continue;
            Home& h = w.homes[a.dwelling];
            if (h.owner < 0 || lives(w, f, h.owner)) continue;
            const Money due = h.rent * static_cast<Money>(f.members.size());
            Money paid = spend(w, "rent", a, h.account, who(h), due);
            if (paid < due && a.spouse >= 0) paid += spend(w, "rent", w.citizens[a.spouse], h.account, who(h), due - paid);
            a.arrears = paid < due ? a.arrears + 1 : 0;
            tenants[h.id] = 1;
            late[h.id] |= paid < due;
            if (a.arrears < 3) continue;
            w.note(a, "evicted: could not pay the rent");
            w.settle(f, shelterWithFamily(w, f));
        }
        std::vector<int> people = w.residents();
        Money rentSum = 0;
        int rented = 0;
        for (Home& h : w.homes) {
            if (h.owner < 0) continue;
            const Money keep = cost(w.marketPrice[Goods], w.repairNeeds(h)) + h.debt / std::max(1, h.debtMonths);
            Citizen& o = w.citizens[h.owner];
            if (h.account.money > keep)
                o.weekIncomeOther += income(w, "rent income", h.account, who(h), o, h.account.money - keep);
            const double full = static_cast<double>(people[h.id]) / h.places;
            if (people[h.id] > 0 && !tenants[h.id]) {  // the owner's own home: only a guess for later
                h.rent = w.marketRent;
                continue;
            }
            // Up when people who can pay find nothing; down for empty places and unpaid rent.
            const double change = full <= 0.5 || late[h.id] ? -w.rules.rentStep : full >= 1 && wouldRent_ > 0 ? w.rules.rentStep : 0;
            h.rent = std::clamp(h.rent + static_cast<Money>(static_cast<double>(h.rent) * change), kMinPrice, highestPrice(w));
            rentSum += h.rent;
            ++rented;
        }
        if (rented) w.marketRent = rentSum / rented;

        // Moving. Homeless and crowded people look; so do adults who live with their parents.
        std::vector<int> order(families.size());
        std::iota(order.begin(), order.end(), 0);
        w.rngEconomy.shuffle(order);
        const double wage = toCoins(meanWage(w));
        unhoused_ = wouldRent_ = 0;
        for (int i : order) {
            const Household& f = families[i];
            Citizen& a = w.citizens[f.leader];
            const int size = static_cast<int>(f.members.size()), now = a.dwelling;
            double earn = 0, saved = 0;
            for (int m : f.members) {
                const Citizen& c = w.citizens[m];
                saved += toCoins(funds(c));
                if (c.site >= 0) earn += toCoins(w.sites[c.site].wage) * 28;
            }
            const bool guest = now >= 0 && !owns(f, w.homes[now].owner) && lives(w, f, w.homes[now].owner);
            const bool crowded = now >= 0 && people[now] > w.homes[now].places;
            buyHome(w, f, now, saved, earn);
            if (now >= 0 && owns(f, w.homes[now].owner)) continue;
            if (now >= 0 && !crowded && !(guest && w.rngEconomy.chance(0.1))) continue;
            const double limit = 0.4 * earn + saved / 24;  // the most they pay
            int best = -1;
            double bestCost = 0;
            for (const Home& h : w.homes) {
                if (h.id == now || h.places - people[h.id] < size) continue;
                const double rent = h.owner >= 0 && !owns(f, h.owner) ? toCoins(h.rent) * size : 0;
                if (rent > limit) continue;
                const double travel = a.site >= 0 ? 0.004 * w.distance(h.cell, w.sites[a.site].cell) * wage * 28 : 0;
                if (best < 0 || rent + travel < bestCost) { best = h.id; bestCost = rent + travel; }
            }
            if (best < 0 && now < 0) best = shelterWithFamily(w, f);
            if (best < 0) {
                a.waitDays += 28;
                ++unhoused_;
                wouldRent_ += limit >= meanRent(w) * size;
                continue;
            }
            if (now >= 0) people[now] -= size;
            people[best] += size;
            w.settle(f, best);
        }
    }

    static bool owns(const Household& f, int owner) { return std::find(f.members.begin(), f.members.end(), owner) != f.members.end(); }
    static bool lives(const World& w, const Household& f, int owner) {  // owner or close family
        if (owner < 0) return false;
        if (owns(f, owner)) return true;
        for (int m : f.members)
            if (w.citizens[m].guardian < 0 && w.relatives(w.citizens[m], w.citizens[owner])) return true;
        return false;
    }
    // Family takes people in, up to twice the room there is.
    static int shelterWithFamily(const World& w, const Household& f) {
        const std::vector<int> people = w.residents();
        for (const Home& h : w.homes)
            if (h.id != w.citizens[f.leader].dwelling && h.owner >= 0 && lives(w, f, h.owner) &&
                people[h.id] + static_cast<int>(f.members.size()) <= 2 * h.places)
                return h.id;
        return -1;
    }

    // Families with savings buy the home they live in, or one without an owner.
    static void buyHome(World& w, const Household& f, int now, double saved, double earn) {
        if (now < 0 || owns(f, w.homes[now].owner) || !w.rngEconomy.chance(0.05)) return;
        Home& h = w.homes[now];
        if (h.debt > 0) return;
        const double value = toCoins(projectValue(w, Housing)) * h.condition, rents = toCoins(h.rent) * h.places * 13 * 8;
        const double price = h.owner < 0 ? value / 2 : std::max(value, rents);  // eight years of rent
        Citizen& a = w.citizens[f.leader];
        const Money full = coins(price);
        Money loan = 0;
        if (saved < price * 1.3) {
            loan = coins(price * w.rules.maxLoanShare);
            const double due = price * w.rules.maxLoanShare * (1.0 / (w.rules.loanYears * 13) + w.bank.rate * kPeriod);
            if (saved < price * (1 - w.rules.maxLoanShare) * 1.3 || due > 0.35 * earn || !canLend(w, loan)) return;
        }
        // Everything passes through the account of the home.
        if (funds(a) + (a.spouse >= 0 ? funds(w.citizens[a.spouse]) : 0) < full - loan) return;
        const int seller = h.owner;
        const Money before = h.account.money;
        Money paid = spend(w, "home purchase", a, h.account, who(h), full - loan);
        if (paid < full - loan && a.spouse >= 0) paid += spend(w, "home purchase", w.citizens[a.spouse], h.account, who(h), full - loan - paid);
        if (paid < full - loan) {  // the bank had no cash: undo
            w.pay("purchase cancelled", h.account, who(h), a.account, who(a), paid);
            return;
        }
        if (loan > 0) lend(w, h, loan);
        const Money sum = h.account.money - before;
        if (seller >= 0) w.pay("home purchase", h.account, who(h), w.citizens[seller].account, who(w.citizens[seller]), sum);
        else w.pay("home purchase", h.account, who(h), w.store, kTreasury, sum);
        h.owner = f.leader;
        w.note(a, "bought home " + std::to_string(h.id));
    }

    // ---- investment ---------------------------------------------------------

    static void manageProject(World& w, Site& s) {
        s.weekLabor = 0;
        if (s.owner < 0) {
            while (!s.workers.empty()) w.leaveJob(w.citizens[s.workers.back()], "laid off: the project stopped");
            s.wantedWorkers = 0;
            return;
        }
        const int vacancies = s.wantedWorkers - static_cast<int>(s.workers.size());
        if (vacancies > 0) s.wage += static_cast<Money>(static_cast<double>(s.wage) * w.rules.wageStep * (1 + 3.0 * vacancies / s.wantedWorkers));
        const auto need = w.buildCost(s.output);
        const double left = 1 - s.progress;
        const Money rest = coins(left * need[0] / 0.7 * toCoins(s.wage)) + cost(w.marketPrice[Materials], w.projectNeeds(s, Materials)) +
                           cost(w.marketPrice[Goods], w.projectNeeds(s, Goods));
        Citizen& o = w.citizens[s.owner];
        if (s.account.money < rest) spend(w, "project funding", o, s.account, who(s), std::min(rest - s.account.money, funds(o) / 4));
        const Money twoWeeks = std::max<Money>(1, s.wage * 2 * kWeek);
        s.wantedWorkers = static_cast<int>(std::min<Money>(w.usefulBuilders(s), s.account.money / twoWeeks));
        while (static_cast<int>(s.workers.size()) > s.wantedWorkers) w.leaveJob(w.citizens[s.workers.back()], "laid off: nothing to build with");
        s.idleWeeks = s.workers.empty() ? s.idleWeeks + 1 : 0;
        if (s.idleWeeks > 52) {
            w.note(o, "gave up a building project");
            w.pay("project closed", s.account, who(s), o.account, who(o), std::max<Money>(0, s.account.money - s.debt));
            s.owner = -1;
            s.idleWeeks = 0;
        }
    }

    // One yearly return for each kind of project, compared with what the money costs.
    void invest(World& w) {
        const double wage = toCoins(meanWage(w));
        std::vector<int> people = w.living;
        for (int t = 0; t < kTargets; ++t) {
            const Resource target = static_cast<Resource>(t);
            int active = 0, stalled = -1, spare = 0, sites = 0, staff = 0, room = 0;
            for (const Site& s : w.sites) {
                if (s.output != target || s.gone()) continue;
                if (s.building) {
                    if (s.owner < 0) stalled = s.id;
                    else ++active;
                } else if (s.deposit != 0) {
                    ++sites;
                    spare += !s.open;
                    staff += static_cast<int>(s.workers.size());
                    room += s.open ? s.capacity : 0;
                }
            }
            double yearly = 0;
            if (target == Housing) {
                int places = 0;
                for (const Home& h : w.homes) places += h.places;
                if (active > static_cast<int>(w.living.size()) / 100) continue;
                if (places > static_cast<int>(w.living.size()) * 13 / 10 && wouldRent_ == 0) continue;
                yearly = meanRent(w) * w.params.homePlaces * 13 * 0.9;
            } else {
                if (spare > 0 || active > sites / 10 || staff < room * 0.8) continue;
                const double nominal = w.params.productivity[t] * 0.7;
                yearly = (toCoins(w.marketPrice[t]) - unitCost(w, target, wage / nominal)) * nominal * w.params.siteCapacity[t] * 0.7 * kYear;
            }
            const double price = toCoins(projectValue(w, target)) * 1.15;
            if (yearly <= 0 || price <= 0) continue;
            w.rngEconomy.shuffle(people);
            for (int id : people) {
                Citizen& c = w.citizens[id];
                if (c.guardian >= 0 || w.age(c) < 18 || w.age(c) > 75) continue;
                if (yearly / price < w.bank.rate + 0.05 + 0.25 * (1 - c.mind.risk)) continue;
                const double own = std::min(price, toCoins(funds(c)) * 0.6);
                if (own < price * (1 - w.rules.maxLoanShare)) continue;
                if (!w.rngEconomy.chance(0.2 + 0.6 * c.mind.ambition)) continue;
                const Money loan = coins(price - own);
                if (loan > 0 && !canLend(w, loan)) continue;
                const int id2 = stalled >= 0 ? stalled : w.startProject(target, id);
                if (id2 < 0) break;  // no suitable land
                Site& s = w.sites[id2];
                s.owner = id;
                s.wage = meanWage(w);
                spend(w, "investment", c, s.account, who(s), coins(own));
                if (loan > 0) lend(w, s, loan);
                w.note(c, std::string("invested in a new project: ") + kResourceNames[t]);
                break;
            }
        }
    }

    // Tax money goes first to adults who cannot pay two weeks of basic needs. The rest,
    // above a small reserve, goes to all adults equally: a treasury that only collects
    // would take the money out of the economy.
    static void support(World& w) {
        if (w.store.money <= 0) return;
        const Money line = coins(basket(w) * 14);
        std::vector<int> all, poor;
        for (int id : w.living) {
            if (w.citizens[id].guardian >= 0) continue;
            all.push_back(id);
            if (funds(w.citizens[id]) < line) poor.push_back(id);
        }
        auto payAll = [&](const char* kind, const std::vector<int>& people, Money each) {
            for (int id : people) w.pay(kind, w.store, kTreasury, w.citizens[id].account, who(w.citizens[id]), each);
        };
        if (!poor.empty()) payAll("support", poor, std::min(line, w.store.money / static_cast<Money>(poor.size())));
        const Money people = static_cast<Money>(all.size()), rest = w.store.money - line * people / 4;
        if (people > 0 && rest > 0) payAll("equal payment", all, rest / people);
    }

    void payWages(World& w) {
        for (Site& s : w.sites) {
            const std::vector<int> staff = s.workers;
            if (staff.empty()) continue;
            const Money due = s.wage * kWeek;
            const Money each = std::min(due, s.account.money / static_cast<Money>(staff.size()));
            for (int id : staff) {
                Citizen& c = w.citizens[id];
                c.weekIncomeWork += income(w, "wage", s.account, who(s), c, each);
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
            // Money that a loan still needs stays in the business.
            o.weekIncomeOther += income(w, "closing payout", s.account, who(s), o, std::max<Money>(0, s.account.money - s.debt));
            return;
        }
        if (s.account.money > buffer) {
            const Money profit = income(w, "dividend", s.account, who(s), o, (s.account.money - buffer) / 2);
            (o.site == s.id ? o.weekIncomeWork : o.weekIncomeOther) += profit;
        } else if (s.account.money < buffer / 3 && margin(w, s) > 0) {
            spend(w, "owner investment", o, s.account, who(s), std::min(funds(o) / 3, buffer / 2));
        }
        // A business that lives from its stock for a while is not idle.
        s.idleWeeks = s.workers.empty() && s.weekSold == 0 ? s.idleWeeks + 1 : 0;
        if (s.idleWeeks >= 8) {
            s.open = false;
            w.note(o, "closed site " + std::to_string(s.id));
        }
    }

    static double margin(const World& w, const Site& s) {  // coins per unit
        return toCoins(s.price) - unitCost(w, s.output, toCoins(s.wage) / std::max(0.01, s.outputPerWorker));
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
        // Demand counts only while buyers can pay. When the price has driven nearly all
        // of them away, a higher price brings nothing.
        if (missed > 0 && wanted < kThinDemand * s.outputPerWorker) change = -step;
        else if (missed > 0) change = std::max(change, 0.0) + step * urgent * missed;
        // Stock is running out, but making more would lose money: move the price to the cost.
        else if (days < target && profit <= 0) change = std::max(change, step * urgent * (target - days) / target);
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

    void updatePrices(World& w) {
        for (int r = 0; r < kResources; ++r) {
            Money sum = 0;
            int n = 0;
            for (const Site& s : w.sites)
                if (s.output == r && s.open && s.produces()) { sum += s.price; ++n; }
            if (n) w.marketPrice[r] = sum / n;
            else {
                // Nobody sells: buyers bid as they do at an empty shop.
                const bool demand = toUnits(unserved_[r]) / kWeek >= kThinDemand * w.params.productivity[r];
                const double change = w.rules.priceStep * (demand ? w.rules.urgency : -1);
                w.marketPrice[r] = std::clamp(w.marketPrice[r] + static_cast<Money>(static_cast<double>(w.marketPrice[r]) * change), kMinPrice, highestPrice(w));
            }
        }
    }

    void matchJobs(World& w) {
        std::vector<int> order = w.living;
        w.rngEconomy.shuffle(order);
        const double need = std::max(1e-6, basket(w) + meanRent(w) / 28);
        int seekers = 0, employed = 0;
        for (int id : order) {
            Citizen& c = w.citizens[id];
            if (!w.canWork(c) || c.guardian >= 0) {
                if (c.site >= 0) w.leaveJob(c, "stopped work: age or health");
                c.joblessDays = 0;
                continue;
            }
            const double savedDays = toCoins(funds(c)) / need;
            const bool rich = savedDays > (w.age(c) >= 65 ? 1 : 10) * kYear;
            if (rich) {
                if (c.site >= 0) w.leaveJob(c, "stopped work: lives on savings");
                c.joblessDays = 0;
                continue;
            }
            // People with savings can wait for a better offer. People without savings
            // take any pay, because no pay is worse.
            const double reserve = need * 1.2 * std::min(1.0, savedDays / 90) * (c.goal == Goal::FindWork ? 1 - 0.3 * std::min(1.0, w.params.goalEffect) : 1.0);
            double best = reserve;
            if (c.site >= 0) {
                const double now = toCoins(w.sites[c.site].wage);
                if (now < reserve * 0.8) w.leaveJob(c, "quit: the wage was too low");
                else if (w.rngEconomy.chance(0.05 + 0.15 * c.mind.ambition)) best = now * 1.1;
                else { ++employed; continue; }
            }
            Site* pick = nullptr;
            for (Site& s : w.sites) {
                if (!s.open || static_cast<int>(s.workers.size()) >= s.wantedWorkers || s.id == c.site) continue;
                const double value = toCoins(s.wage) * w.commute(c, s.cell) * (c.occupation == s.job() ? 1.1 : 1.0);
                if (value > best) { best = value; pick = &s; }
            }
            if (pick) w.hire(c, *pick);
            if (c.site >= 0) ++employed;
            else { c.joblessDays += kWeek; ++seekers; }
        }
        unemployment_ = seekers + employed ? static_cast<double>(seekers) / (seekers + employed) : 0;
    }

    // Buys from the cheapest seller upward. Records demand that stayed unmet.
    void buy(World& w, Account& a, Party p, Resource r, Qty want, Money budget, Qty weekNeed,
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
            if (s.output == r && s.open && s.produces()) open.push_back(s.id);
        if (open.empty()) unserved_[r] += missing;
        for (int id : open) w.sites[id].weekUnmet += missing / static_cast<Qty>(open.size());
    }

    void shop(World& w) {
        unserved_ = {};
        std::array<std::vector<int>, kResources> sellers;
        for (const Site& s : w.sites)
            if (s.owner >= 0 && s.produces() && s.account.stock[s.output] > 0) sellers[s.output].push_back(s.id);
        for (auto& v : sellers)
            std::stable_sort(v.begin(), v.end(), [&](int a, int b) { return w.sites[a].price < w.sites[b].price; });

        const std::vector<double> share = w.householdShares();
        const int people = static_cast<int>(w.citizens.size());
        std::vector<int> buyers;  // citizens as id, homes above them, businesses as -1 - id
        for (int id : w.living)
            if (w.citizens[id].guardian < 0) buyers.push_back(id);
        for (const Site& s : w.sites)
            if (s.building || (s.open && s.produces() && s.wantedWorkers > 0)) buyers.push_back(-1 - s.id);
        for (const Home& h : w.homes)
            if (h.owner >= 0 && h.condition < 0.9) buyers.push_back(people + h.id);
        w.rngEconomy.shuffle(buyers);
        for (int b : buyers) {
            if (b >= people) {
                Home& h = w.homes[b - people];
                const Qty q = w.repairNeeds(h) - h.account.stock[Goods];
                const Money price = cost(w.marketPrice[Goods], q) * 6 / 5;
                if (h.account.money < price) {
                    Citizen& o = w.citizens[h.owner];
                    spend(w, "home upkeep", o, h.account, who(h), std::min(price - h.account.money, funds(o) / 10));
                }
                buy(w, h.account, who(h), Goods, q, h.account.money, q, sellers[Goods]);
            } else if (b >= 0) {
                Citizen& c = w.citizens[b];
                const std::array<std::pair<Resource, double>, 3> basics{
                    {{Water, w.params.waterNeed}, {Food, w.params.foodNeed}, {Energy, w.params.energyNeed}}};
                for (auto [r, need] : basics) {
                    const Qty day = units(need * share[b]);
                    buy(w, c.account, who(c), r, 14 * day - c.account.stock[r], c.account.money, 7 * day, sellers[r]);
                }
                // Comfort: a part of the savings each week; patient people spend less.
                const Money budget = std::min(c.account.money, comfortBudget(c));
                const Qty goods = budget * kUnit / std::max<Money>(1, w.marketPrice[Goods]);
                buy(w, c.account, who(c), Goods, goods, budget, goods, sellers[Goods]);
            } else {
                Site& s = w.sites[-1 - b];
                const Money wages = s.wage * kWeek * static_cast<Money>(s.workers.size());
                for (Resource r : {Materials, Goods}) {  // projects and repairs
                    if (!s.building && (r == Materials || s.output == Goods || s.condition > 0.9)) continue;
                    const Qty q = s.building ? w.projectNeeds(s, r) : w.repairNeeds(s) - s.account.stock[r];
                    buy(w, s.account, who(s), r, q, std::max<Money>(0, s.account.money - wages), q, sellers[r]);
                }
                if (s.building) continue;
                const double output = s.wantedWorkers * s.outputPerWorker;
                for (int r = 0; r < kResources; ++r) {
                    const double need = w.params.inputs[s.output][r] * output;
                    if (need <= 0 || handIsCheaper(w, s.output, toCoins(s.wage) / std::max(0.01, s.outputPerWorker))) continue;
                    const Money keep = s.wage * kWeek * static_cast<Money>(s.workers.size());
                    buy(w, s.account, who(s), static_cast<Resource>(r), units(14 * need) - s.account.stock[r],
                        std::max<Money>(0, s.account.money - keep), units(7 * need), sellers[r]);
                }
            }
        }
    }

    // People with savings and nerve take over closed sites that look profitable.
    static void foundBusinesses(World& w) {
        const Money wage = meanWage(w);
        std::vector<int> people = w.living;
        w.rngEconomy.shuffle(people);
        for (Site& s : w.sites) {
            if (s.open || !s.produces() || s.deposit == 0 || s.debt > 0) continue;
            const double nominal = w.params.productivity[s.output] * s.quality * 0.7;
            const double profit = toCoins(w.marketPrice[s.output]) - unitCost(w, s.output, toCoins(wage) / nominal);
            if (profit <= 0) continue;
            const Money capital = wage * kMonth * 2 + coins(inputCost(w, s.output) * nominal * 2 * kMonth);
            for (int id : people) {
                Citizen& c = w.citizens[id];
                if (!w.canWork(c) || c.guardian >= 0 || funds(c) < capital * 3 / 2) continue;
                if (!w.rngEconomy.chance(c.mind.risk * c.mind.ambition)) continue;
                if (s.owner >= 0 && s.owner != id) {
                    Citizen& old = w.citizens[s.owner];
                    spend(w, "site purchase", c, old.account, who(old), capital / 10);
                }
                spend(w, "founding capital", c, s.account, who(s), capital);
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
