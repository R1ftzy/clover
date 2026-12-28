#pragma once
// One registry holds the key, unit and mathematical definition of each metric.
// The API, the CLI and the dashboard all read this table.
#include <array>
#include <vector>

namespace civ {

class World;

enum Metric {
    Population, Births, Deaths, HungerDeaths, InfantDeaths, AgeAtDeath,
    RealGdp, RealGdpPerCapita, Productivity, Unemployment, FoodStockDays, FoodInsecurity,
    MedianWealth, WealthGini, ConsumptionGini, Happiness, Health, Motivation,
    FoodPrice, MeanWage, OpenSites,
    Workplaces, Condition, Investment, Homeless, PlacesPerPerson, Rent, InterestRate, Debt, BankFailures,
    InformalTrade, Theft, Trust, kMetrics
};

struct MetricInfo {
    const char* key;
    const char* label;
    const char* unit;
    const char* definition;
};
const std::array<MetricInfo, kMetrics>& metricInfo();

struct MetricRow {
    int day = 0;
    std::array<double, kMetrics> value{};
};

double gini(std::vector<double> values);   // values must be >= 0
double median(std::vector<double> values);
MetricRow measure(const World&);

struct Summary {
    int n = 0;
    double mean = 0, median = 0, sd = 0, min = 0, max = 0;
};
Summary summarize(const std::vector<double>& values);  // sd is the sample sd (n - 1)

}  // namespace civ
