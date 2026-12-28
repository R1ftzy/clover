#pragma once
#include <deque>
#include <memory>
#include <string>
#include <vector>

#include "civ/config.hpp"
#include "civ/metrics.hpp"
#include "civ/rng.hpp"
#include "civ/types.hpp"

namespace civ {

enum class Sex : std::uint8_t { Female, Male };
enum class Cause : std::uint8_t { None, AgeOrIllness, Hunger, Thirst };
enum class Goal : std::uint8_t { Survive, FindWork, GetHome, StartFamily, AcquireWealth, HelpOthers, ImproveLife };
enum class Memory : std::uint8_t { Hunger, Jobless, Homeless, Robbed, LostSavings, Help, Grief, Count };
constexpr int kMemories = static_cast<int>(Memory::Count);
const char* name(Cause);
const char* name(Goal);
const char* name(Memory);

struct Personality {
    double ambition, risk, altruism, aggression, sociability, patience, trust;
};

struct LifeEvent {
    int day;
    std::string text;
};

// Why a person took a goal: the best and the second best choice with their scores.
struct Decision {
    int day;
    Goal goal, other;
    double score, otherScore;
    const char* why;
};

struct Citizen {
    int id = -1;
    std::string name;
    Sex sex = Sex::Female;
    int birthDay = 0;
    bool alive = true;
    int deathDay = -1;
    Cause cause = Cause::None;

    int mother = -1, father = -1, spouse = -1;
    int guardian = -1;  // the adult who feeds this child
    std::vector<int> children;
    std::vector<int> friends;

    Personality traits{};        // from birth, never changes
    Personality mind{};          // the traits after memories and the goal; choices use this
    std::array<double, kMemories> memory{};  // strength of each kind of memory, 0..1
    std::array<int, kMemories> memoryDay{};  // the last time it happened
    double education = 0.5;      // 0..1
    int desiredChildren = 2;
    int pregnantUntil = -1;
    int babyFather = -1;

    int home = 0;                // cell index
    int dwelling = -1;           // Home id; -1 means homeless
    double space = 1;            // 0 homeless .. 1 enough room in a sound home
    int arrears = 0;             // rent payments missed in a row
    int waitDays = 0;            // time on the housing list
    int site = -1;               // workplace
    int occupation = -1;         // resource sector of the last job
    int experienceDays = 0;      // in that sector
    int joblessDays = 0;
    int sickUntil = -1;

    Account account;
    Money deposit = 0;           // claim on the bank, not cash
    Money weekIncomeWork = 0;    // since the last weekly step
    Money weekIncomeOther = 0;
    double nutrition = 1, hydration = 1, comfort = 0.3, health = 0.9;
    double motivation = 0.5, stress = 0.2, happiness = 0.6;
    Stock monthUse{};            // consumed since the last metrics row
    Qty monthFoodNeed = 0;
    Goal goal = Goal::ImproveLife;
    std::deque<Decision> decisions;
    std::deque<LifeEvent> history;
};

enum class Terrain : std::uint8_t { Water, Plain, Forest, Hill };

struct Cell {
    Terrain terrain = Terrain::Plain;
    double fertility = 0;
    bool residential = false;
    int site = -1;
};

struct Site {
    int id = -1;
    Resource output = Food;
    int cell = 0;
    int capacity = 0;
    double quality = 1;          // land or ore quality, scales output
    Qty deposit = -1;            // ore left; -1 means no limit
    int owner = -1;              // citizen id, or -1 for the collective / nobody
    bool open = true;
    bool building = false;       // a project: `output` says what it will become
    double progress = 1;         // 0..1 while building
    double condition = 1;        // 0 ruin .. 1 new; scales output
    Money debt = 0;              // loan on this property; the owner pays it
    double debtRate = 0;
    int debtMonths = 0, missedPayments = 0;
    std::vector<int> workers;
    Account account;

    bool produces() const { return !building && output < kResources; }
    bool gone() const { return !building && output == Housing; }  // a free slot
    int job() const { return building ? kBuilder : output; }

    // What the manager sees and decides.
    Money price = 0, wage = 0;
    int wantedWorkers = 0;
    int idleWeeks = 0;
    double expectedDemand = 0;   // units per day
    double outputPerWorker = 0;  // units per worker-day, smoothed
    double weekLabor = 0;        // worker-days present this week
    Qty weekOutput = 0, weekSold = 0, weekUnmet = 0;
};

struct Home {
    int id = -1;
    int cell = 0;
    int places = 4;
    int owner = -1;              // citizen id; -1 for collective or nobody
    double condition = 1;
    Money rent = 0;              // per person and four weeks
    Money debt = 0;
    double debtRate = 0;
    int debtMonths = 0, missedPayments = 0;
    Account account;             // rent in, repairs out
};

// People who live and move together: an adult, the partner and their children.
struct Household {
    int leader;
    std::vector<int> members;
};

struct Bank {
    Account account;             // cash reserves
    Money deposits = 0;          // always the sum of Citizen::deposit
    Money loans = 0;             // always the sum of all debts
    double rate = 0.05;          // yearly
    int failures = 0;
};

// One line of the bounded transaction journal.
struct Transaction {
    int day;
    const char* kind;
    Party from, to;
    int resource;  // -1 when only money moves
    Qty qty;
    Money money;
};

// Totals since day 0. World::audit checks them against the real stocks.
struct Flows {
    Stock initial{}, produced{}, usedAsInput{}, consumed{}, spoiled{};
    Money money = 0;
};

class World;

// The economic institution. The world calls it; everything physical is outside it.
class Economy {
public:
    virtual ~Economy() = default;
    virtual void start(World&) = 0;
    virtual void weekly(World&) = 0;
    // Money, homes and businesses of the dead. Household goods are already passed on.
    virtual void settleEstate(World&, Citizen&, const std::vector<int>& heirs) = 0;
    // Share of this person's future consumption that depends on their own work, 0..1.
    virtual double ownReward(const World&, const Citizen&) const = 0;
    // Share of this person's output that goes to everybody, 0..1.
    virtual double commonReward(const World&, const Citizen&) const = 0;
};
std::unique_ptr<Economy> makeMarketEconomy();
std::unique_ptr<Economy> makePlannedEconomy();

class World {
public:
    World(std::uint64_t seed, const Params&, const Rules&);

    void step();  // one day
    int day() const { return day_; }
    // Empty when every unit and coin is accounted for.
    std::string audit() const;
    // Hash of the complete state; equal hashes mean equal worlds.
    std::uint64_t hash() const;

    // State. Read it freely; only the engine changes it.
    Params params;
    Rules rules;
    int width = 0, height = 0;
    std::vector<Cell> cells;
    std::vector<Citizen> citizens;  // index == id; the dead stay for the family tree
    std::vector<int> living;        // ids, ascending
    std::vector<Site> sites;        // workplaces and projects
    std::vector<Home> homes;
    Account store;                  // the common store (plan) or the treasury (market)
    Bank bank;
    Flows flows;
    std::vector<MetricRow> history; // one row per month
    std::deque<Transaction> journal;
    std::vector<int> deathAges;     // days, in order of death
    std::vector<int> deathDays;
    int monthBirths = 0, monthDeaths = 0, monthHungerDeaths = 0, monthInfantDeaths = 0;
    Stock monthProduced{}, monthInputs{};
    double monthBuilt = 0;          // value of building and repair work, base coins
    double monthStolen = 0, monthBarter = 0;  // base coins
    int monthBankFailures = 0;
    double monthLabor = 0;
    std::array<Money, kResources> marketPrice{};  // last known price per sector
    Money marketRent = kCoin;       // per person and four weeks

    // Streams, one per subsystem.
    Rng rngLife, rngSocial, rngEconomy;

    // Helpers shared by the subsystems.
    int age(const Citizen& c) const { return (day_ - c.birthDay) / kYear; }
    bool adult(const Citizen& c) const { return age(c) >= 16; }
    bool canWork(const Citizen& c) const { return c.alive && age(c) >= 16 && age(c) < 75 && c.health > 0.25; }
    double needShare(const Citizen& c) const { return age(c) < 14 ? params.childShare : 1.0; }
    Qty dailyNeed(const Citizen& c, Resource r) const;
    Citizen& pantryOwner(Citizen& c);
    std::vector<double> householdShares() const;  // need shares per pantry owner id
    double distance(int cellA, int cellB) const;
    double commute(const Citizen& c, int cell) const;
    double skill(const Citizen& c, int job) const;
    double effort(const Citizen& c) const;
    void hire(Citizen&, Site&);
    void leaveJob(Citizen&, const std::string& why);
    void note(Citizen&, std::string text);
    void remember(Citizen&, Memory, double strength);
    double familyDrive(const Citizen&) const;  // changes the chance to find a partner or have a child

    std::vector<Household> households() const;
    std::vector<int> residents() const;  // people per home id
    void settle(const Household&, int home);  // -1: homeless
    bool relatives(const Citizen&, const Citizen&) const;
    // Work, materials and goods for one project of this kind.
    std::array<double, 3> buildCost(Resource target) const;
    // Opens a project on free land. Returns the site id, or -1 without suitable land.
    int startProject(Resource target, int owner);
    // Units of a resource that the project still has to receive.
    Qty projectNeeds(const Site&, Resource) const;
    Qty repairNeeds(const Site&) const;
    Qty repairNeeds(const Home&) const;
    int usefulBuilders(const Site&) const;  // builders the delivered inputs can keep busy for two weeks
    void barter();  // people swap rations directly

    // The only ways to move things. Each one writes the journal.
    void give(const char* kind, Account& from, Party fromId, Account& to, Party toId, Resource, Qty);
    void pay(const char* kind, Account& from, Party fromId, Account& to, Party toId, Money);
    void trade(Account& buyer, Party buyerId, Site& seller, Resource, Qty, Money price);

private:
    friend struct WorldBuilder;
    void produce();
    void construct(Site&);
    void finish(Site&);
    void maintain();
    void steal();
    void gather();
    void spoil();
    void eat();
    void mutualAid();
    void updateMinds();
    void remind(Citizen&);      // fades old memories, adds what hurts now
    void chooseGoal(Citizen&);
    void shapeMind(Citizen&);
    void mortality();
    void die(Citizen&, Cause);
    void births();
    void socialLife();
    void addToJournal(Transaction);

    int day_ = 0;
    std::uint64_t seed_;
    std::unique_ptr<Economy> economy_;
};

class Simulation {
public:
    explicit Simulation(const ExperimentConfig&);
    void step();
    int day() const { return worlds.empty() ? 0 : worlds.front().day(); }
    std::vector<World> worlds;
};

}  // namespace civ
