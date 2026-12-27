#pragma once
#include <array>
#include <cstdint>
#include <string>
#include <vector>

#include "civ/types.hpp"

namespace civ {

enum class Ownership { Private, Collective };
enum class Allocation { Market, Plan };
enum class Inheritance { Family, Collective };

// The institutions. This is the only part that differs between the two worlds.
// Political governance is a separate subsystem (milestone 4), not a field here.
struct Rules {
    std::string name = "World";
    Ownership ownership = Ownership::Private;
    Allocation allocation = Allocation::Market;
    // Who gets money and businesses at death. Household goods always go to family.
    Inheritance inheritance = Inheritance::Family;

    // Market institutions.
    double ownerFraction = 0.15;     // share of adults who own the first businesses
    double priceStep = 0.03;         // weekly price change in a mild shortage or glut
    double wageStep = 0.02;          // weekly wage change for a mild lack of staff
    double urgency = 10;             // a total shortage multiplies these steps by this
    double targetStockDays = 20;     // stock a business wants to hold
    double expansion = 1.0;          // extra output wanted, as a multiple of the profit margin

    // Planning institutions.
    int planPeriodDays = 28;         // time between two plans
    double planReportNoise = 0.10;   // error in reported productivity, plus or minus
    double planReserveDays = 30;     // central store the plan aims at
    double planMaxGoodsPerDay = 0.5; // goods target per person per day
};

// Physical and human constants. Always identical in both worlds.
struct Params {
    int population = 100;

    // Daily needs of an adult. A child under 14 needs childShare of them.
    double foodNeed = 1.0;
    double waterNeed = 1.0;
    double energyNeed = 0.3;
    double childShare = 0.6;

    // Output per effective worker-day.
    std::array<double, kResources> productivity{7.0, 40.0, 15.0, 6.0, 3.0};
    // Input per unit of output, [output][input].
    std::array<std::array<double, kResources>, kResources> inputs{{
        {0, 0.5, 0, 0, 0},      // food: water
        {0, 0, 0, 0, 0},        // water
        {0, 0, 0, 0.1, 0},      // energy: materials
        {0, 0, 0.2, 0, 0},      // materials: energy
        {0, 0, 0.5, 1.0, 0},    // goods: energy, materials
    }};
    std::array<int, kResources> sitesPer100{8, 3, 2, 3, 5};
    std::array<int, kResources> siteCapacity{8, 6, 6, 8, 10};  // workers
    // Gathering from nature, for adults whose pantry is nearly empty. People with
    // a job only have one day in seven for it.
    double gatherFood = 1.5;         // most a healthy adult finds per day
    double gatherWater = 6.0;
    double wildFoodPerCell = 0.03;   // what one land cell offers per day
    double foodSpoilPerWeek = 0.02;
    double mineDeposit = 1'000'000;    // units of ore under each mine
    double initialStockDays = 30;    // starting stock, in days of basic need

    double coinsPerAdult = 120;      // starting money where money is used
    double coinsPerSite = 600;

    double marriageChance = 0.06;    // per month for a single adult who looks
    double birthChance = 0.045;      // per month for a couple that wants a child
    double illnessChance = 1.0 / 720;// per day
};

struct ExperimentConfig {
    std::uint64_t seed = 1;
    int days = 50 * kYear;
    Params params;
    std::vector<Rules> worlds;
};

Rules capitalism();
Rules communism();
ExperimentConfig defaultExperiment();
// Empty when valid, otherwise the reason. Combinations without an
// implementation are refused, not silently run as something else.
std::string validate(const ExperimentConfig&);

}  // namespace civ
