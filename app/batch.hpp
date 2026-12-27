#pragma once
#include <nlohmann/json.hpp>

#include "civ/config.hpp"

// Runs seeds config.seed .. config.seed + runs - 1 and summarizes the outcomes.
nlohmann::json runBatch(const civ::ExperimentConfig&, int runs, int threads);

// Repeats the batch with one assumption changed at a time. Every numeric setting
// is multiplied by (1 - step) and (1 + step); an empty `only` means all of them.
nlohmann::json runSensitivity(const civ::ExperimentConfig&, int runs, int threads, double step, const std::string& only);
