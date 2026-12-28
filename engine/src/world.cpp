#include "civ/world.hpp"

#include <algorithm>
#include <bit>
#include <cmath>
#include <stdexcept>

#include "builder.hpp"

namespace civ {

const char* name(Cause c) {
    switch (c) {
        case Cause::None: return "none";
        case Cause::AgeOrIllness: return "age or illness";
        case Cause::Hunger: return "hunger";
        case Cause::Thirst: return "thirst";
    }
    return "";
}

const char* name(Goal g) {
    switch (g) {
        case Goal::Survive: return "survive";
        case Goal::FindWork: return "find work";
        case Goal::GetHome: return "get a better home";
        case Goal::StartFamily: return "start a family";
        case Goal::AcquireWealth: return "acquire wealth";
        case Goal::HelpOthers: return "help others";
        case Goal::ImproveLife: return "improve quality of life";
    }
    return "";
}

World::World(std::uint64_t seed, const Params& p, const Rules& r)
    : params(p), rules(r), rngLife(seed, 10), rngSocial(seed, 11), rngEconomy(seed, 12), seed_(seed) {
    WorldBuilder::build(*this, seed);
    economy_ = r.allocation == Allocation::Market ? makeMarketEconomy() : makePlannedEconomy();
    economy_->start(*this);
    auto add = [&](const Account& a) {
        for (int i = 0; i < kResources; ++i) flows.initial[i] += a.stock[i];
        flows.money += a.money;
    };
    for (const Citizen& c : citizens) add(c.account);
    for (const Site& s : sites) add(s.account);
    for (const Home& h : homes) add(h.account);
    add(store);
    add(bank.account);
}

void World::step() {
    produce();
    gather();
    eat();
    mortality();
    births();
    if (day_ % kWeek == kWeek - 1) {
        steal();
        economy_->weekly(*this);
        maintain();
        mutualAid();
        spoil();
        updateMinds();
    }
    if (day_ % kMonth == kMonth - 1) {
        socialLife();
        history.push_back(measure(*this));
        for (int id : living) {
            citizens[id].monthUse = {};
            citizens[id].monthFoodNeed = 0;
        }
        monthProduced = monthInputs = {};
        monthLabor = monthBuilt = monthStolen = monthBarter = 0;
        monthBankFailures = 0;
        monthBirths = monthDeaths = monthHungerDeaths = monthInfantDeaths = 0;
    }
    ++day_;
}

// ---- helpers --------------------------------------------------------------

Qty World::dailyNeed(const Citizen& c, Resource r) const {
    const double base = r == Food ? params.foodNeed : r == Water ? params.waterNeed : r == Energy ? params.energyNeed : 0;
    return units(base * needShare(c));
}

Citizen& World::pantryOwner(Citizen& c) { return c.guardian >= 0 ? citizens[c.guardian] : c; }

std::vector<double> World::householdShares() const {
    std::vector<double> share(citizens.size(), 0.0);
    for (int id : living) {
        const Citizen& c = citizens[id];
        share[c.guardian >= 0 ? c.guardian : id] += needShare(c);
    }
    return share;
}

double World::distance(int a, int b) const {
    const double dx = a % width - b % width, dy = a / width - b / width;
    return std::sqrt(dx * dx + dy * dy);
}

double World::commute(const Citizen& c, int cell) const { return std::max(0.6, 1.0 - 0.008 * distance(c.home, cell)); }

double World::skill(const Citizen& c, int job) const {
    const double practice = c.occupation == job ? std::min(1.0, c.experienceDays / 1080.0) : 0.0;
    return (0.7 + 0.6 * c.education) * (1.0 + 0.2 * practice);
}

// A very weak person still does half of the work of a healthy one.
double World::effort(const Citizen& c) const { return (0.5 + 0.5 * c.health) * (0.4 + 0.6 * c.motivation); }

void World::note(Citizen& c, std::string text) {
    c.history.push_back({day_, std::move(text)});
    if (c.history.size() > 40) c.history.pop_front();
}

void World::hire(Citizen& c, Site& s) {
    if (c.site >= 0) leaveJob(c, "left for another job");
    if (c.occupation != s.job()) {
        c.occupation = s.job();
        c.experienceDays = 0;
    }
    c.site = s.id;
    c.joblessDays = 0;
    s.workers.push_back(c.id);
    note(c, std::string("started work in ") + kJobNames[s.job()] + " at site " + std::to_string(s.id));
}

void World::leaveJob(Citizen& c, const std::string& why) {
    if (c.site < 0) return;
    std::erase(sites[c.site].workers, c.id);
    c.site = -1;
    note(c, why);
}

// ---- transfers ------------------------------------------------------------

void World::addToJournal(Transaction t) {
    journal.push_back(t);
    if (journal.size() > 2000) journal.pop_front();
}

void World::give(const char* kind, Account& from, Party fromId, Account& to, Party toId, Resource r, Qty q) {
    q = std::min(q, from.stock[r]);
    if (q <= 0) return;
    from.stock[r] -= q;
    to.stock[r] += q;
    addToJournal({day_, kind, fromId, toId, r, q, 0});
}

void World::pay(const char* kind, Account& from, Party fromId, Account& to, Party toId, Money m) {
    m = std::min(m, from.money);
    if (m <= 0) return;
    from.money -= m;
    to.money += m;
    addToJournal({day_, kind, fromId, toId, -1, 0, m});
}

void World::trade(Account& buyer, Party buyerId, Site& seller, Resource r, Qty q, Money price) {
    const Money m = cost(price, q);
    if (q <= 0) return;
    if (q > seller.account.stock[r] || m > buyer.money) throw std::logic_error("trade without cover");
    seller.account.stock[r] -= q;
    buyer.stock[r] += q;
    buyer.money -= m;
    seller.account.money += m;
    seller.weekSold += q;
    addToJournal({day_, "sale", {PartyKind::Site, seller.id}, buyerId, r, q, m});
}

// ---- physical processes ---------------------------------------------------

void World::produce() {
    for (Site& s : sites) {
        if (!s.open || s.workers.empty()) continue;
        if (s.building) {
            construct(s);
            continue;
        }
        double labor = 0;
        int present = 0;
        for (int id : s.workers) {
            Citizen& c = citizens[id];
            if (c.sickUntil > day_) continue;
            labor += effort(c) * skill(c, s.output) * commute(c, s.cell);
            ++present;
            ++c.experienceDays;
        }
        if (!present) continue;
        monthLabor += present;
        s.weekLabor += present;
        Qty out = units(labor * params.productivity[s.output] * s.quality * s.condition);
        s.outputPerWorker += 0.05 * (toUnits(out) / present - s.outputPerWorker);
        // Inputs and ore limit output (fixed proportions). A mine can also be worked by
        // hand. Without that, a world with no energy and no materials could never restart.
        const Qty byHand = s.output == Materials ? static_cast<Qty>(static_cast<double>(out) * params.handMining) : 0;
        const auto& need = params.inputs[s.output];
        for (int r = 0; r < kResources; ++r)
            if (need[r] > 0) out = std::min(out, static_cast<Qty>(s.account.stock[r] / need[r]));
        out = std::max(out, byHand);
        if (s.deposit >= 0) out = std::min(out, s.deposit);
        if (out <= 0) continue;
        for (int r = 0; r < kResources; ++r) {
            if (need[r] <= 0) continue;
            const Qty used = std::min(s.account.stock[r], static_cast<Qty>(std::ceil(out * need[r])));
            s.account.stock[r] -= used;
            flows.usedAsInput[r] += used;
            monthInputs[r] += used;
        }
        if (s.deposit >= 0) s.deposit -= out;
        s.account.stock[s.output] += out;
        s.weekOutput += out;
        flows.produced[s.output] += out;
        monthProduced[s.output] += out;
    }
}

void World::gather() {
    if (living.empty()) return;
    int land = 0;
    for (const Cell& c : cells) land += c.terrain != Terrain::Water;
    Qty wild = units(land * params.wildFoodPerCell);
    const std::vector<double> share = householdShares();
    // Another person goes first each day, because wild food can run out.
    const size_t n = living.size(), first = static_cast<size_t>(day_) % n;
    for (size_t i = 0; i < n; ++i) {
        Citizen& c = citizens[living[(first + i) % n]];
        if (c.guardian >= 0 || !adult(c) || c.sickUntil > day_) continue;
        const double time = (0.5 + 0.5 * c.health) * (c.site >= 0 ? 1.0 / 7 : 1.0);
        for (Resource r : {Water, Food}) {
            const Qty want = units((r == Food ? params.foodNeed : params.waterNeed) * share[c.id] * 2) - c.account.stock[r];
            Qty q = std::min(want, units((r == Food ? params.gatherFood : params.gatherWater) * time));
            if (r == Food) q = std::min(q, wild);
            if (q <= 0) continue;
            if (r == Food) wild -= q;
            c.account.stock[r] += q;
            flows.produced[r] += q;
            monthProduced[r] += q;
            addToJournal({day_, "gathered", {PartyKind::Nature, 0}, {PartyKind::Citizen, c.id}, r, q, 0});
        }
    }
}

void World::spoil() {
    auto rot = [&](Account& a) {
        const Qty q = static_cast<Qty>(a.stock[Food] * params.foodSpoilPerWeek);
        a.stock[Food] -= q;
        flows.spoiled[Food] += q;
    };
    for (int id : living) rot(citizens[id].account);
    for (Site& s : sites) rot(s.account);
    rot(store);
}

void World::eat() {
    // First add up what each pantry must supply, then share a shortage equally.
    std::vector<Stock> want(citizens.size()), have(citizens.size());
    std::vector<Qty> shares(citizens.size(), 0);
    for (int id : living) {
        const int p = pantryOwner(citizens[id]).id;
        for (Resource r : {Food, Water, Energy}) want[p][r] += dailyNeed(citizens[id], r);
        shares[p] += units(needShare(citizens[id]));
    }
    for (int id : living) {
        have[id] = citizens[id].account.stock;
        // Goods wear out: one twentieth of the stock per day.
        want[id][Goods] = std::max(have[id][Goods] / 20, std::min<Qty>(have[id][Goods], 50));
    }
    for (int id : living) {
        Citizen& c = citizens[id];
        Citizen& owner = pantryOwner(c);
        const int p = owner.id;
        std::array<double, kResources> met{};
        for (Resource r : {Food, Water, Energy}) {
            const Qty need = dailyNeed(c, r);
            const Qty take = have[p][r] >= want[p][r] ? need : need * have[p][r] / want[p][r];
            owner.account.stock[r] -= take;
            flows.consumed[r] += take;
            c.monthUse[r] += take;
            met[r] = need > 0 ? static_cast<double>(take) / need : 1.0;
        }
        c.monthFoodNeed += dailyNeed(c, Food);
        const Qty goods = shares[p] > 0 ? want[p][Goods] * units(needShare(c)) / shares[p] : 0;
        owner.account.stock[Goods] -= goods;
        flows.consumed[Goods] += goods;
        c.monthUse[Goods] += goods;

        c.nutrition += (met[Food] - c.nutrition) / 20;
        c.hydration += (met[Water] - c.hydration) / 4;
        const double g = toUnits(goods) / needShare(c);
        c.comfort += (0.5 * g / (g + 0.2) + 0.2 * met[Energy] + 0.3 * c.space - c.comfort) / 60;
    }
}

void World::mutualAid() {
    // People who run out of food ask family first, then friends.
    const std::vector<double> share = householdShares();
    for (int id : living) {
        Citizen& c = citizens[id];
        if (c.guardian >= 0) continue;
        for (Resource r : {Water, Food}) {
            const Qty day = units((r == Food ? params.foodNeed : params.waterNeed) * share[id]);
            if (c.account.stock[r] >= 3 * day) continue;
            std::vector<int> ask;
            if (c.spouse >= 0) ask.push_back(c.spouse);
            for (int p : {c.mother, c.father})
                if (p >= 0) ask.push_back(p);
            ask.insert(ask.end(), c.children.begin(), c.children.end());
            const size_t kin = ask.size();
            ask.insert(ask.end(), c.friends.begin(), c.friends.end());
            for (size_t k = 0; k < ask.size() && c.account.stock[r] < 7 * day; ++k) {
                Citizen& d = citizens[ask[k]];
                if (!d.alive || d.guardian >= 0) continue;
                const Qty keep = units((r == Food ? params.foodNeed : params.waterNeed) * share[d.id] * 5);
                if (d.account.stock[r] <= keep) continue;
                if (!rngSocial.chance(d.mind.altruism + (k < kin ? 0.4 : 0.0))) continue;
                const Qty q = std::min(7 * day - c.account.stock[r], d.account.stock[r] - keep);
                give("gift", d.account, {PartyKind::Citizen, d.id}, c.account, {PartyKind::Citizen, id}, r, q);
                remember(c, Memory::Help, 0.1);
            }
        }
    }
}

// ---- minds, health, death -------------------------------------------------

void World::updateMinds() {
    for (int id : living) {
        Citizen& c = citizens[id];
        remind(c);
        const bool grown = adult(c);
        const double fed = std::min(c.nutrition, c.hydration);
        if (grown) {
            // The same formula in both worlds. The institution only says which part
            // of the reward is personal and which part is shared.
            const double a = c.mind.ambition, b = c.mind.altruism;
            const double target =
                (a * economy_->ownReward(*this, c) + b * economy_->commonReward(*this, c)) / std::max(0.01, a + b);
            c.motivation += 0.1 * (target - c.motivation);
        }
        const bool jobless = c.joblessDays > 0;
        const double strain = std::min(1.0, 0.6 * (1 - fed) + (jobless ? 0.3 : 0.0) + (c.sickUntil > day_ ? 0.2 : 0.0) +
                                             0.3 * params.memoryEffect * c.memory[static_cast<size_t>(Memory::Grief)]);
        c.stress += 0.2 * (strain - c.stress);
        int bonds = 0;
        for (int f : c.friends) bonds += citizens[f].alive;
        const bool family = c.spouse >= 0 || c.guardian >= 0;
        const double belonging = std::min(1.0, (family ? 0.5 : 0.0) + 0.125 * bonds);
        c.happiness = 0.30 * fed + 0.20 * c.health + 0.20 * c.comfort + 0.15 * belonging + 0.15 * (1 - c.stress);

        chooseGoal(c);
        shapeMind(c);
        const int years = age(c);
        c.weekIncomeWork = c.weekIncomeOther = 0;

        // Children learn from the home; hunger slows learning.
        if (years >= 6 && years < 16) {
            const double teacher = c.guardian >= 0 ? citizens[c.guardian].education : 0.3;
            const double aptitude = (c.traits.ambition + c.traits.patience) / 2;
            c.education += 0.004 * ((0.5 * teacher + 0.5 * aptitude + 0.05) * fed - c.education);
        }
    }
}

static double yearlyDeathRisk(double age) {
    static constexpr double at[][2] = {{0, 0.02}, {1, 0.004}, {5, 0.002}, {30, 0.003}, {50, 0.007}, {60, 0.015},
                                       {70, 0.035}, {80, 0.09}, {90, 0.22}, {100, 0.5}, {115, 1.0}};
    for (size_t i = 1; i < std::size(at); ++i)
        if (age < at[i][0]) {
            const double t = (age - at[i - 1][0]) / (at[i][0] - at[i - 1][0]);
            return at[i - 1][1] + t * (at[i][1] - at[i - 1][1]);
        }
    return 1.0;
}

void World::mortality() {
    std::vector<std::pair<int, Cause>> dead;
    for (int id : living) {
        Citizen& c = citizens[id];
        const double fed = std::min(c.nutrition, c.hydration);
        const double years = static_cast<double>(day_ - c.birthDay) / kYear;
        // Only founders share identities. Reserve the first draw for mortality
        // so illness eligibility and duration cannot shift it.
        const bool paired = params.pairedHealth && id < params.population;
        Rng daily;
        if (paired) daily = Rng(seed_, (1ULL << 63) | (std::uint64_t(day_) << 32) | std::uint64_t(id));
        Rng& illness = paired ? daily : rngLife;
        const double deathDraw = paired ? daily.uniform() : 0;
        if (c.sickUntil <= day_ && illness.chance(params.illnessChance * (2 - c.health)))
            c.sickUntil = day_ + 5 + illness.below(25);
        const double frailty = std::clamp(1.0 - (years - 50) / 100, 0.5, 1.0);
        const double target = (0.2 + 0.8 * fed) * frailty * (c.sickUntil > day_ ? 0.6 : 1.0) * (0.85 + 0.15 * c.space);
        c.health += (target - c.health) / 40;

        const double natural = yearlyDeathRisk(years) / kYear * (1 + 2 * (1 - c.health));
        auto lack = [](double level, double rate) {
            const double x = std::max(0.0, 1 - level / 0.5);
            return rate * x * x;
        };
        const double hunger = lack(c.nutrition, 0.04), thirst = lack(c.hydration, 0.25);
        const double u = paired ? deathDraw : rngLife.uniform();
        if (u < natural) dead.push_back({id, Cause::AgeOrIllness});
        else if (u < natural + hunger) dead.push_back({id, Cause::Hunger});
        else if (u < natural + hunger + thirst) dead.push_back({id, Cause::Thirst});
    }
    for (auto [id, cause] : dead) die(citizens[id], cause);
}

void World::die(Citizen& c, Cause cause) {
    c.alive = false;
    c.deathDay = day_;
    c.cause = cause;
    c.pregnantUntil = -1;
    std::erase(living, c.id);
    leaveJob(c, "work ended by death");
    note(c, std::string("died: ") + name(cause));
    ++monthDeaths;
    monthHungerDeaths += cause != Cause::AgeOrIllness;
    monthInfantDeaths += day_ - c.birthDay < kYear;
    deathAges.push_back(day_ - c.birthDay);
    deathDays.push_back(day_);

    std::vector<int> heirs;
    if (c.spouse >= 0) {
        heirs.push_back(c.spouse);
        citizens[c.spouse].spouse = -1;
        note(citizens[c.spouse], "lost their partner " + c.name);
        remember(citizens[c.spouse], Memory::Grief, 0.8);
    }
    for (int k : c.children)
        if (citizens[k].alive) heirs.push_back(k);
    if (heirs.empty())
        for (int p : {c.mother, c.father})
            if (p >= 0 && citizens[p].alive) heirs.push_back(p);
    for (int k : c.children) remember(citizens[k], Memory::Grief, 0.4);
    for (int p : {c.mother, c.father})
        if (p >= 0) remember(citizens[p], Memory::Grief, 0.8);
    for (int f : c.friends) remember(citizens[f], Memory::Grief, 0.2);
    c.spouse = -1;

    // New guardians for the children this person fed.
    int kindest = -1;
    for (int id : living) {
        const Citizen& x = citizens[id];
        if (x.guardian < 0 && age(x) >= 18 && age(x) < 65 &&
            (kindest < 0 || x.mind.altruism > citizens[kindest].mind.altruism))
            kindest = id;
    }
    for (int id : living) {
        Citizen& k = citizens[id];
        if (k.guardian != c.id) continue;
        k.guardian = -1;
        for (int p : {k.mother, k.father})
            if (p >= 0 && citizens[p].alive && k.guardian < 0) k.guardian = p;
        if (k.guardian < 0) k.guardian = kindest;
        if (k.guardian >= 0) {
            k.home = citizens[k.guardian].home;
            k.dwelling = citizens[k.guardian].dwelling;
        }
    }

    // Household goods stay in the family; without family, a random adult gets them.
    int keeper = heirs.empty() ? -1 : pantryOwner(citizens[heirs[0]]).id;
    if (keeper < 0 && !living.empty()) keeper = pantryOwner(citizens[living[rngSocial.below(static_cast<int>(living.size()))]]).id;
    if (keeper >= 0)
        for (int r = 0; r < kResources; ++r)
            give("household goods", c.account, {PartyKind::Citizen, c.id}, citizens[keeper].account,
                 {PartyKind::Citizen, keeper}, static_cast<Resource>(r), c.account.stock[r]);
    economy_->settleEstate(*this, c, heirs);
}

void World::births() {
    const std::vector<int> now = living;
    for (int id : now) {
        if (citizens[id].guardian >= 0 && age(citizens[id]) >= 16) {
            Citizen& c = citizens[id];
            c.guardian = -1;
            note(c, "came of age");
        }
        if (citizens[id].pregnantUntil != day_) continue;
        Citizen baby = WorldBuilder::person(*this, rngLife);
        Citizen& mum = citizens[id];
        const int dad = mum.babyFather;
        baby.birthDay = day_;
        baby.mother = id;
        baby.father = dad;
        baby.guardian = mum.guardian >= 0 ? mum.guardian : id;
        baby.home = mum.home;
        baby.dwelling = mum.dwelling;
        baby.space = mum.space;
        baby.education = 0.05;
        // Half of each trait comes from the parents, half is new.
        auto mix = [&](double Personality::* t) {
            const double parents = dad >= 0 ? (mum.traits.*t + citizens[dad].traits.*t) / 2 : mum.traits.*t;
            baby.traits.*t = 0.5 * parents + 0.5 * baby.traits.*t;
        };
        for (auto t : {&Personality::ambition, &Personality::risk, &Personality::altruism, &Personality::aggression,
                       &Personality::sociability, &Personality::patience, &Personality::trust})
            mix(t);
        baby.mind = baby.traits;
        mum.pregnantUntil = -1;
        mum.children.push_back(baby.id);
        note(mum, "had a child, " + baby.name);
        if (dad >= 0) {
            citizens[dad].children.push_back(baby.id);
            if (citizens[dad].alive) note(citizens[dad], "had a child, " + baby.name);
        }
        note(baby, "was born");
        living.push_back(baby.id);
        citizens.push_back(std::move(baby));
        ++monthBirths;
    }
}

void World::socialLife() {
    auto closeness = [](const Personality& a, const Personality& b) {
        return 1 - (std::abs(a.ambition - b.ambition) + std::abs(a.altruism - b.altruism) +
                    std::abs(a.sociability - b.sociability) + std::abs(a.patience - b.patience)) / 4;
    };
    const std::vector<double> share = householdShares();
    std::vector<int> order = living;
    rngSocial.shuffle(order);
    const int n = static_cast<int>(order.size());
    for (int id : order) {
        Citizen& c = citizens[id];
        if (age(c) < 18) continue;

        // Friends: mostly colleagues, otherwise somebody at random.
        if (c.friends.size() < 8 && rngSocial.chance(0.15 * c.mind.sociability)) {
            int other = order[rngSocial.below(n)];
            if (c.site >= 0 && rngSocial.chance(0.7)) {
                const auto& w = sites[c.site].workers;
                other = w[rngSocial.below(static_cast<int>(w.size()))];
            }
            Citizen& o = citizens[other];
            if (other != id && age(o) >= 16 && o.friends.size() < 8 && !relatives(c, o) &&
                std::find(c.friends.begin(), c.friends.end(), other) == c.friends.end() &&
                rngSocial.chance((c.mind.trust + o.mind.trust) / 2)) {
                c.friends.push_back(other);
                o.friends.push_back(id);
            }
        }
        if (rngSocial.chance(0.02))  // drop friends who died
            std::erase_if(c.friends, [&](int f) { return !citizens[f].alive; });

        // Couples.
        if (c.spouse < 0 && age(c) < 50 && rngSocial.chance(params.marriageChance * familyDrive(c))) {
            int best = -1;
            double bestScore = 0.75;
            for (int k = 0; k < 12; ++k) {
                const Citizen& o = citizens[order[rngSocial.below(n)]];
                if (o.sex == c.sex || o.spouse >= 0 || age(o) < 18 || std::abs(age(o) - age(c)) > 12 || relatives(c, o)) continue;
                const double score = closeness(c.traits, o.traits);
                if (score > bestScore) { bestScore = score; best = o.id; }
            }
            if (best >= 0) {
                Citizen& o = citizens[best];
                c.spouse = best;
                o.spouse = id;
                const bool stay = c.dwelling >= 0 && (o.dwelling < 0 || c.site >= 0);
                Citizen& mover = stay ? o : c;
                Citizen& stayer = stay ? c : o;
                mover.home = stayer.home;
                mover.dwelling = stayer.dwelling;
                for (int k : living)  // own and adopted children
                    if (citizens[k].guardian == mover.id) {
                        citizens[k].home = stayer.home;
                        citizens[k].dwelling = stayer.dwelling;
                    }
                note(c, "formed a couple with " + o.name);
                note(o, "formed a couple with " + c.name);
            }
        }

        // Children: the couple decides, and only when food and water look secure.
        if (c.sex == Sex::Female && c.spouse >= 0 && c.pregnantUntil < 0 && age(c) < 43) {
            const Citizen& o = citizens[c.spouse];
            int kids = 0;
            for (int k : c.children) kids += citizens[k].alive;
            const double wanted = (c.desiredChildren + o.desiredChildren) / 2.0;
            const Qty larder = c.account.stock[Food] + o.account.stock[Food];
            const Qty tank = c.account.stock[Water] + o.account.stock[Water];
            const double mouths = share[id] + share[o.id];
            const bool secure = std::min(c.nutrition, c.hydration) > 0.9 && toUnits(larder) > 4 * params.foodNeed * mouths &&
                                toUnits(tank) > 4 * params.waterNeed * mouths;
            if (kids < wanted && secure && rngSocial.chance(params.birthChance * (familyDrive(c) + familyDrive(o)) / 2)) {
                c.pregnantUntil = day_ + 270;
                c.babyFather = c.spouse;
            }
        }
    }
}

// ---- checks ---------------------------------------------------------------

std::string World::audit() const {
    Stock now{};
    Money money = 0;
    bool negative = false;
    auto add = [&](const Account& a) {
        for (int r = 0; r < kResources; ++r) {
            now[r] += a.stock[r];
            negative |= a.stock[r] < 0;
        }
        money += a.money;
        negative |= a.money < 0;
    };
    for (const Citizen& c : citizens) add(c.account);
    Money deposits = 0, debts = 0;
    for (const Citizen& c : citizens) deposits += c.deposit;
    for (const Site& s : sites) {
        add(s.account);
        debts += s.debt;
    }
    for (const Home& h : homes) {
        add(h.account);
        debts += h.debt;
    }
    add(store);
    add(bank.account);
    if (deposits != bank.deposits) return "the bank's deposits do not match the savings of the citizens";
    if (debts != bank.loans) return "the bank's loans do not match the debts";
    if (negative) return "an account is below zero";
    for (int r = 0; r < kResources; ++r) {
        const Qty expected = flows.initial[r] + flows.produced[r] - flows.usedAsInput[r] - flows.consumed[r] - flows.spoiled[r];
        if (expected != now[r])
            return std::string(kResourceNames[r]) + ": expected " + std::to_string(expected) + ", found " + std::to_string(now[r]);
    }
    if (money != flows.money) return "money: expected " + std::to_string(flows.money) + ", found " + std::to_string(money);
    return "";
}

std::uint64_t World::hash() const {
    std::uint64_t h = 1469598103934665603ull;
    auto add = [&](std::uint64_t v) {
        for (int i = 0; i < 8; ++i) {
            h ^= (v >> (8 * i)) & 0xff;
            h *= 1099511628211ull;
        }
    };
    auto num = [&](std::int64_t v) { add(static_cast<std::uint64_t>(v)); };
    auto real = [&](double v) { add(std::bit_cast<std::uint64_t>(v)); };
    auto account = [&](const Account& a) {
        for (Qty q : a.stock) num(q);
        num(a.money);
    };
    num(day_);
    if (params.pairedHealth) add(seed_);
    for (const Citizen& c : citizens) {
        for (int v : {c.birthDay, c.deathDay, c.mother, c.father, c.spouse, c.guardian, c.pregnantUntil, c.home, c.site,
                      c.occupation, c.experienceDays, c.joblessDays, c.sickUntil, c.desiredChildren, c.dwelling, c.arrears, c.waitDays})
            num(v);
        for (double v : {c.education, c.nutrition, c.hydration, c.comfort, c.health, c.motivation, c.stress, c.happiness,
                         c.traits.ambition, c.traits.risk, c.traits.altruism, c.traits.aggression, c.traits.sociability,
                         c.traits.patience, c.traits.trust})
            real(v);
        for (int f : c.friends) num(f);
        real(c.space);
        num(c.deposit);
        if (params.memoryEffect > 0 || params.goalEffect > 0) {  // without them this state changes nothing
            for (double m : c.memory) real(m);
            num(static_cast<int>(c.goal));
        }
        account(c.account);
    }
    for (const Cell& c : cells) {
        num(static_cast<int>(c.terrain) * 2 + c.residential);
        real(c.fertility);
        num(c.site);
    }
    for (const Site& s : sites) {
        for (std::int64_t v : {std::int64_t{s.owner}, std::int64_t{s.open}, std::int64_t{s.wantedWorkers}, s.deposit, s.price, s.wage})
            num(v);
        real(s.expectedDemand);
        real(s.outputPerWorker);
        num(s.output);
        num(s.building);
        real(s.progress);
        real(s.condition);
        num(s.debt);
        real(s.debtRate);
        num(s.debtMonths);
        num(s.missedPayments);
        for (int w : s.workers) num(w);
        account(s.account);
    }
    for (const Home& h : homes) {
        for (std::int64_t v : {std::int64_t{h.cell}, std::int64_t{h.places}, std::int64_t{h.owner}, h.rent, h.debt,
                               std::int64_t{h.debtMonths}, std::int64_t{h.missedPayments}})
            num(v);
        real(h.condition);
        real(h.debtRate);
        account(h.account);
    }
    account(store);
    account(bank.account);
    num(bank.deposits);
    num(marketRent);
    num(bank.loans);
    real(bank.rate);
    for (const Rng* r : {&rngLife, &rngSocial, &rngEconomy}) add(r->state());
    return h;
}

Simulation::Simulation(const ExperimentConfig& c) {
    if (const std::string error = validate(c); !error.empty()) throw std::invalid_argument(error);
    for (const Rules& r : c.worlds) worlds.emplace_back(c.seed, c.params, r);
}

void Simulation::step() {
    for (World& w : worlds) w.step();
}

}  // namespace civ
