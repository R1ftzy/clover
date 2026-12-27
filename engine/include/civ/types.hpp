#pragma once
// Basic quantities. All stocks and money are integers, so conservation is exact.
#include <array>
#include <cstdint>
#include <string>

namespace civ {

using Qty = std::int64_t;    // thousandths of a unit
using Money = std::int64_t;  // millionths of a coin
constexpr Qty kUnit = 1'000;
constexpr Money kCoin = 1'000'000;
constexpr int kYear = 360;  // days
constexpr int kMonth = 30;
constexpr int kWeek = 7;

// Housing is not a stock. It stands for homes as the target of a building project.
enum Resource { Food, Water, Energy, Materials, Goods, kResources, Housing = kResources };
constexpr int kTargets = kResources + 1;  // what can be built: a site per resource, or a home
inline constexpr std::array<const char*, kTargets> kResourceNames{
    "food", "water", "energy", "materials", "goods", "housing"};
constexpr int kBuilder = kResources;      // the occupation of builders
inline constexpr std::array<const char*, kTargets> kJobNames{
    "food", "water", "energy", "materials", "goods", "construction"};

inline Qty units(double u) { return static_cast<Qty>(u * kUnit); }
inline Money coins(double c) { return static_cast<Money>(c * kCoin); }
inline double toUnits(Qty q) { return static_cast<double>(q) / kUnit; }
inline double toCoins(Money m) { return static_cast<double>(m) / kCoin; }
// Price is per whole unit.
inline Money cost(Money price, Qty q) { return price * q / kUnit; }

using Stock = std::array<Qty, kResources>;

// Everything that can own something has exactly one account.
struct Account {
    Stock stock{};
    Money money = 0;
};

enum class PartyKind : std::uint8_t { Nature, Citizen, Site, Store, Home, Bank };
struct Party {
    PartyKind kind = PartyKind::Nature;
    int id = -1;
};

}  // namespace civ
