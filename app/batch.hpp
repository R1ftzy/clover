#pragma once
#include <nlohmann/json.hpp>

#include "civ/config.hpp"

// Runs seeds config.seed .. config.seed + runs - 1 and summarizes the outcomes.
nlohmann::json runBatch(const civ::ExperimentConfig&, int runs, int threads);
