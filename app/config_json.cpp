#include "config_json.hpp"

#include <charconv>
#include <fstream>
#include <set>
#include <stdexcept>
#include <type_traits>
#include <utility>

using nlohmann::json;
using namespace civ;

namespace {

template <class T>
T integer(const json& j, const std::string& field) {
    if (j.is_number_unsigned()) {
        const auto n = j.get<std::uint64_t>();
        if (std::in_range<T>(n)) return static_cast<T>(n);
    } else if (j.is_number_integer()) {
        const auto n = j.get<std::int64_t>();
        if (std::in_range<T>(n)) return static_cast<T>(n);
    }
    throw std::invalid_argument(field + " must be an integer in range");
}

// Reads known keys and refuses the rest, so a typing error in an experiment
// file cannot silently run the default.
class Reader {
public:
    Reader(const json& j, std::string where) : j_(j), where_(std::move(where)) {
        if (!j.is_object()) throw std::invalid_argument(where_ + " must be an object");
    }
    template <class T>
    void operator()(const char* key, T& value) {
        known_.insert(key);
        if (!j_.contains(key)) return;
        try {
            const auto& item = j_.at(key);
            if constexpr (std::is_integral_v<T> && !std::is_same_v<T, bool>) {
                value = integer<T>(item, where_ + "." + key);
            } else if constexpr (std::is_same_v<T, std::array<int, kResources>>) {
                if (!item.is_array() || item.size() != value.size())
                    throw std::invalid_argument(where_ + "." + key + " needs one integer per resource");
                for (size_t i = 0; i < value.size(); ++i)
                    value[i] = integer<int>(item[i], where_ + "." + key + "[" + std::to_string(i) + "]");
            } else {
                value = item.get<T>();
            }
        } catch (const json::exception&) {
            throw std::invalid_argument(where_ + "." + key + " has the wrong type");
        }
    }
    void finish() const {
        for (const auto& [key, value] : j_.items())
            if (!known_.count(key)) throw std::invalid_argument(where_ + ": unknown key '" + key + "'");
    }

private:
    const json& j_;
    std::string where_;
    std::set<std::string> known_;
};

struct Writer {
    json out = json::object();
    template <class T>
    void operator()(const char* key, T& value) { out[key] = value; }
};

template <class Io>
void fields(Io& io, Params& p) {
    io("population", p.population);
    io("pairedHealth", p.pairedHealth);
    io("foodNeed", p.foodNeed);
    io("waterNeed", p.waterNeed);
    io("energyNeed", p.energyNeed);
    io("childShare", p.childShare);
    io("productivity", p.productivity);
    io("inputs", p.inputs);
    io("sitesPer100", p.sitesPer100);
    io("siteCapacity", p.siteCapacity);
    io("gatherFood", p.gatherFood);
    io("gatherWater", p.gatherWater);
    io("wildFoodPerCell", p.wildFoodPerCell);
    io("foodSpoilPerWeek", p.foodSpoilPerWeek);
    io("mineDeposit", p.mineDeposit);
    io("handMining", p.handMining);
    io("initialStockDays", p.initialStockDays);
    io("coinsPerAdult", p.coinsPerAdult);
    io("coinsPerSite", p.coinsPerSite);
    io("marriageChance", p.marriageChance);
    io("birthChance", p.birthChance);
    io("illnessChance", p.illnessChance);
    io("siteLabor", p.siteLabor);
    io("siteMaterials", p.siteMaterials);
    io("siteGoods", p.siteGoods);
    io("homeLabor", p.homeLabor);
    io("homeMaterials", p.homeMaterials);
    io("homeGoods", p.homeGoods);
    io("homePlaces", p.homePlaces);
    io("siteBuilders", p.siteBuilders);
    io("homeBuilders", p.homeBuilders);
    io("siteWear", p.siteWear);
    io("homeWear", p.homeWear);
    io("siteRepairGoods", p.siteRepairGoods);
    io("homeRepairGoods", p.homeRepairGoods);
    io("theftChance", p.theftChance);
    io("memoryEffect", p.memoryEffect);
    io("memoryYears", p.memoryYears);
    io("goalEffect", p.goalEffect);
}

template <class Io>
void fields(Io& io, Rules& r) {
    io("name", r.name);
    io("ownerFraction", r.ownerFraction);
    io("priceStep", r.priceStep);
    io("wageStep", r.wageStep);
    io("urgency", r.urgency);
    io("expansion", r.expansion);
    io("targetStockDays", r.targetStockDays);
    io("planPeriodDays", r.planPeriodDays);
    io("planReportNoise", r.planReportNoise);
    io("planReserveDays", r.planReserveDays);
    io("planMaxGoodsPerDay", r.planMaxGoodsPerDay);
    io("reserveRatio", r.reserveRatio);
    io("startRate", r.startRate);
    io("maxLoanShare", r.maxLoanShare);
    io("loanYears", r.loanYears);
    io("rentStep", r.rentStep);
    io("taxRate", r.taxRate);
    io("planBuildShare", r.planBuildShare);
    io("planFullShare", r.planFullShare);
}

template <class E>
E pick(const std::string& value, const char* a, E ea, const char* b, E eb) {
    if (value == a) return ea;
    if (value == b) return eb;
    throw std::invalid_argument("'" + value + "' must be '" + a + "' or '" + b + "'");
}

}  // namespace

void applyResetOptions(ExperimentConfig& c, const json& command) {
    Reader read(command, "reset");
    read("population", c.params.population);
    read("days", c.days);
    if (command.contains("seed") && command.at("seed").is_string()) {
        const auto& text = command.at("seed").get_ref<const std::string&>();
        const auto end = text.data() + text.size();
        const auto [ptr, ec] = std::from_chars(text.data(), end, c.seed);
        if (ec != std::errc{} || ptr != end)
            throw std::invalid_argument("reset.seed must be a decimal integer from 0 to 18446744073709551615");
    } else {
        read("seed", c.seed);
    }
}

ExperimentConfig configFromJson(const json& j) {
    ExperimentConfig c = defaultExperiment();
    Reader top(j, "config");
    top("seed", c.seed);
    top("days", c.days);
    json params = json::object(), worlds;
    top("params", params);
    top("worlds", worlds);
    top.finish();
    Reader p(params, "params");
    fields(p, c.params);
    p.finish();
    if (!worlds.is_null()) {
        if (!worlds.is_array()) throw std::invalid_argument("worlds must be a list");
        c.worlds.clear();
        for (const json& w : worlds) {
            Reader read(w, "world");
            std::string preset = "capitalism", ownership, allocation, inheritance;
            read("preset", preset);
            Rules r = pick(preset, "capitalism", 0, "communism", 1) ? communism() : capitalism();
            read("ownership", ownership);
            read("allocation", allocation);
            read("inheritance", inheritance);
            if (!ownership.empty()) r.ownership = pick(ownership, "private", Ownership::Private, "collective", Ownership::Collective);
            if (!allocation.empty()) r.allocation = pick(allocation, "market", Allocation::Market, "plan", Allocation::Plan);
            if (!inheritance.empty())
                r.inheritance = pick(inheritance, "family", Inheritance::Family, "collective", Inheritance::Collective);
            fields(read, r);
            read.finish();
            c.worlds.push_back(r);
        }
    }
    if (const std::string error = validate(c); !error.empty()) throw std::invalid_argument(error);
    return c;
}

json configToJson(const ExperimentConfig& config) {
    ExperimentConfig c = config;
    Writer params;
    fields(params, c.params);
    json worlds = json::array();
    for (Rules& r : c.worlds) {
        Writer w;
        fields(w, r);
        w.out["ownership"] = r.ownership == Ownership::Private ? "private" : "collective";
        w.out["allocation"] = r.allocation == Allocation::Market ? "market" : "plan";
        w.out["inheritance"] = r.inheritance == Inheritance::Family ? "family" : "collective";
        worlds.push_back(w.out);
    }
    return {{"seed", c.seed}, {"days", c.days}, {"params", params.out}, {"worlds", worlds}};
}

ExperimentConfig loadConfig(const std::string& path) {
    std::ifstream in(path);
    if (!in) throw std::invalid_argument("cannot open " + path);
    try {
        return configFromJson(json::parse(in));
    } catch (const json::parse_error& e) {
        throw std::invalid_argument(path + ": " + e.what());
    }
}

json rowToJson(const MetricRow& row) {
    json out = {{"day", row.day}};
    for (int i = 0; i < kMetrics; ++i) out[metricInfo()[i].key] = row.value[i];  // NaN becomes null
    return out;
}

json metricInfoJson() {
    json out = json::array();
    for (const MetricInfo& m : metricInfo())
        out.push_back({{"key", m.key}, {"label", m.label}, {"unit", m.unit}, {"definition", m.definition}});
    return out;
}
