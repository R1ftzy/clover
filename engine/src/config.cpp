#include "civ/config.hpp"

namespace civ {

Rules capitalism() {
    Rules r;
    r.name = "Capitalism";
    return r;
}

Rules communism() {
    Rules r;
    r.name = "Communism";
    r.ownership = Ownership::Collective;
    r.allocation = Allocation::Plan;
    r.inheritance = Inheritance::Collective;
    return r;
}

ExperimentConfig defaultExperiment() {
    ExperimentConfig c;
    c.worlds = {capitalism(), communism()};
    return c;
}

std::string validate(const ExperimentConfig& c) {
    const Params& p = c.params;
    if (c.worlds.empty()) return "at least one world is needed";
    if (c.days < 1) return "days must be 1 or more";
    if (p.population < 20 || p.population > 20'000) return "population must be 20 to 20000";
    for (int r = 0; r < kResources; ++r) {
        if (p.productivity[r] <= 0) return "productivity must be above 0";
        if (p.sitesPer100[r] < 1 || p.siteCapacity[r] < 1) return "each sector needs sites and capacity";
        for (double x : p.inputs[r])
            if (x < 0) return "inputs must not be negative";
    }
    for (double x : {p.foodNeed, p.waterNeed, p.energyNeed, p.childShare, p.initialStockDays, p.mineDeposit,
                     p.coinsPerAdult, p.coinsPerSite, p.gatherFood, p.gatherWater, p.wildFoodPerCell})
        if (x < 0) return "needs, stocks and money must not be negative";
    for (double x : {p.foodSpoilPerWeek, p.marriageChance, p.birthChance, p.illnessChance})
        if (x < 0 || x > 1) return "a rate or chance must be 0 to 1";
    for (const Rules& r : c.worlds) {
        if ((r.ownership == Ownership::Private) != (r.allocation == Allocation::Market))
            return r.name + ": hybrid systems are not implemented yet; use private + market or collective + plan";
        if (r.planPeriodDays < 7) return r.name + ": planPeriodDays must be 7 or more";
        if (r.ownerFraction <= 0 || r.ownerFraction > 1) return r.name + ": ownerFraction must be above 0, up to 1";
        if (r.planReportNoise < 0 || r.planReportNoise >= 1) return r.name + ": planReportNoise must be 0 to below 1";
        if (r.priceStep <= 0 || r.priceStep >= 0.5 || r.wageStep <= 0 || r.wageStep >= 0.5)
            return r.name + ": priceStep and wageStep must be between 0 and 0.5";
        if (r.expansion < 0 || r.expansion > 10) return r.name + ": expansion must be 0 to 10";
        if (r.urgency < 1 || r.urgency > 100) return r.name + ": urgency must be 1 to 100";
    }
    return "";
}

}  // namespace civ
