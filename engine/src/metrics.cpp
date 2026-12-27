#include "civ/metrics.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <numeric>

#include "civ/world.hpp"

namespace civ {
namespace {
// Fixed base prices. They value output and consumption the same way in both worlds.
constexpr std::array<double, kResources> kBasePrice{1.0, 0.15, 0.30, 0.80, 2.50};
constexpr double kNone = std::numeric_limits<double>::quiet_NaN();  // "not applicable"
}  // namespace

const std::array<MetricInfo, kMetrics>& metricInfo() {
    static const std::array<MetricInfo, kMetrics> info{{
        {"population", "Population", "people", "Number of living citizens."},
        {"births", "Births", "per month", "Children born in the month."},
        {"deaths", "Deaths", "per month", "Citizens who died in the month, all causes."},
        {"hunger_deaths", "Deaths from hunger or thirst", "per month", "Deaths in the month with cause hunger or thirst."},
        {"infant_deaths", "Infant deaths", "per month", "Deaths in the month before the first birthday."},
        {"age_at_death", "Mean age at death", "years", "Mean age of everybody who died in the last 10 years. It is not a life expectancy: it depends on the age structure."},
        {"real_gdp", "Real output", "base coins per day", "Value added: sum over resources of (produced or gathered - used as input) x base price, divided by 30. Base prices are fixed: food 1, water 0.15, energy 0.30, materials 0.80, goods 2.50."},
        {"real_gdp_per_capita", "Real output per person", "base coins per day", "Real output / population."},
        {"productivity", "Productivity", "base coins per worker-day", "Real output of the month / worker-days present."},
        {"unemployment", "Unemployment", "share", "People who look for work or wait for an assignment / (those people + employed people)."},
        {"food_stock_days", "Food stock", "days", "All food in the world / daily food need of the population."},
        {"food_insecurity", "Food insecurity", "share", "Share of citizens who ate less than 90 % of their food need in the month."},
        {"median_wealth", "Median wealth", "base coins", "Median over adults of: money / price level + pantry at base prices + businesses owned (cash / price level + stock at base prices). Price level = cost of one day of basic needs at market prices / at base prices; 1 without a market."},
        {"wealth_gini", "Wealth Gini", "0 to 1", "Gini coefficient of adult wealth: sum((2i - n - 1) x_i) / (n sum(x_i)), x sorted ascending."},
        {"consumption_gini", "Consumption Gini", "0 to 1", "Gini coefficient over citizens of monthly consumption at base prices / need share (child under 14 = 0.6)."},
        {"happiness", "Happiness", "0 to 1", "Mean of 0.30 min(nutrition, hydration) + 0.20 health + 0.20 comfort + 0.15 belonging + 0.15 (1 - stress). The weights are an assumption and are the same in both worlds."},
        {"health", "Health", "0 to 1", "Mean health of living citizens."},
        {"motivation", "Motivation to work", "0 to 1", "Mean motivation of adults who work. Effort = (0.5 + 0.5 x health) x (0.4 + 0.6 x motivation)."},
        {"food_price", "Food price", "coins", "Mean asking price of open food businesses. Not applicable without a market."},
        {"mean_wage", "Mean wage", "coins per day", "Mean wage over employed citizens. Not applicable without a market."},
        {"open_sites", "Working sites", "sites", "Production sites with at least one worker."},
    }};
    return info;
}

double gini(std::vector<double> v) {
    const double total = std::accumulate(v.begin(), v.end(), 0.0);
    if (v.empty() || total <= 0) return 0;
    std::sort(v.begin(), v.end());
    const double n = static_cast<double>(v.size());
    double sum = 0;
    for (size_t i = 0; i < v.size(); ++i) sum += (2.0 * static_cast<double>(i + 1) - n - 1) * v[i];
    return sum / (n * total);
}

double median(std::vector<double> v) {
    if (v.empty()) return 0;
    std::sort(v.begin(), v.end());
    const size_t m = v.size() / 2;
    return v.size() % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

Summary summarize(const std::vector<double>& all) {
    std::vector<double> v;
    for (double x : all)
        if (!std::isnan(x)) v.push_back(x);
    Summary s;
    s.n = static_cast<int>(v.size());
    if (v.empty()) {
        s.mean = s.median = s.sd = s.min = s.max = kNone;
        return s;
    }
    s.mean = std::accumulate(v.begin(), v.end(), 0.0) / s.n;
    s.median = median(v);
    double sq = 0;
    for (double x : v) sq += (x - s.mean) * (x - s.mean);
    s.sd = s.n > 1 ? std::sqrt(sq / (s.n - 1)) : 0;
    s.min = *std::min_element(v.begin(), v.end());
    s.max = *std::max_element(v.begin(), v.end());
    return s;
}

MetricRow measure(const World& w) {
    MetricRow row;
    row.day = w.day();
    auto& m = row.value;
    const Params& p = w.params;
    const double n = static_cast<double>(w.living.size());
    const bool market = w.rules.allocation == Allocation::Market;

    m[Population] = n;
    m[Births] = w.monthBirths;
    m[Deaths] = w.monthDeaths;
    m[HungerDeaths] = w.monthHungerDeaths;
    m[InfantDeaths] = w.monthInfantDeaths;

    double ages = 0;
    int dead = 0;
    for (size_t i = w.deathDays.size(); i-- > 0 && w.deathDays[i] > w.day() - 10 * kYear;) {
        ages += static_cast<double>(w.deathAges[i]) / kYear;
        ++dead;
    }
    m[AgeAtDeath] = dead ? ages / dead : kNone;

    double added = 0;
    for (int r = 0; r < kResources; ++r) added += (toUnits(w.monthProduced[r]) - toUnits(w.monthInputs[r])) * kBasePrice[r];
    m[RealGdp] = added / kMonth;
    m[RealGdpPerCapita] = n > 0 ? added / kMonth / n : 0;
    m[Productivity] = w.monthLabor > 0 ? added / w.monthLabor : 0;

    double level = 1;
    if (market) {
        const double base = p.foodNeed * kBasePrice[Food] + p.waterNeed * kBasePrice[Water] + p.energyNeed * kBasePrice[Energy];
        const double now = p.foodNeed * toCoins(w.marketPrice[Food]) + p.waterNeed * toCoins(w.marketPrice[Water]) +
                           p.energyNeed * toCoins(w.marketPrice[Energy]);
        if (base > 0 && now > 0) level = now / base;
    }
    auto worth = [&](const Account& a) {
        double x = toCoins(a.money) / level;
        for (int r = 0; r < kResources; ++r) x += toUnits(a.stock[r]) * kBasePrice[r];
        return x;
    };
    std::vector<double> business(w.citizens.size(), 0.0);
    double foodStock = toUnits(w.store.stock[Food]), foodNeed = 0;
    int working = 0;
    for (const Site& s : w.sites) {
        if (s.owner >= 0) business[s.owner] += worth(s.account);
        foodStock += toUnits(s.account.stock[Food]);
        working += !s.workers.empty();
    }
    m[OpenSites] = working;

    std::vector<double> wealth, consumption;
    double happy = 0, health = 0, motivation = 0, wages = 0;
    int employed = 0, jobless = 0, hungry = 0;
    for (int id : w.living) {
        const Citizen& c = w.citizens[id];
        foodStock += toUnits(c.account.stock[Food]);
        foodNeed += toUnits(w.dailyNeed(c, Food));
        happy += c.happiness;
        health += c.health;
        if (w.adult(c)) wealth.push_back(worth(c.account) + business[id]);
        double used = 0;
        for (int r = 0; r < kResources; ++r) used += toUnits(c.monthUse[r]) * kBasePrice[r];
        consumption.push_back(used / w.needShare(c));
        hungry += static_cast<double>(c.monthUse[Food]) < 0.9 * static_cast<double>(c.monthFoodNeed);
        if (c.site >= 0) {
            ++employed;
            motivation += c.motivation;
            wages += toCoins(w.sites[c.site].wage);
        } else if (c.joblessDays > 0) {
            ++jobless;
        }
    }
    m[Unemployment] = employed + jobless ? static_cast<double>(jobless) / (employed + jobless) : 0;
    m[FoodStockDays] = foodNeed > 0 ? foodStock / foodNeed : 0;
    m[FoodInsecurity] = n > 0 ? hungry / n : 0;
    m[MedianWealth] = median(wealth);
    m[WealthGini] = gini(wealth);
    m[ConsumptionGini] = gini(consumption);
    m[Happiness] = n > 0 ? happy / n : 0;
    m[Health] = n > 0 ? health / n : 0;
    m[Motivation] = employed ? motivation / employed : 0;
    m[FoodPrice] = market ? toCoins(w.marketPrice[Food]) : kNone;
    m[MeanWage] = market && employed ? wages / employed : kNone;
    return row;
}

}  // namespace civ
