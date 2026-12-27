#pragma once
#include "civ/types.hpp"

namespace civ {
// Fixed base prices. They value output and wealth the same way in both worlds.
inline constexpr std::array<double, kResources> kBasePrice{1.0, 0.15, 0.30, 0.80, 2.50};
inline constexpr double kBaseWage = 2.5;
}  // namespace civ
