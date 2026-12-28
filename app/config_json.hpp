#pragma once
#include <nlohmann/json.hpp>
#include <string>

#include "civ/config.hpp"
#include "civ/metrics.hpp"

// Throws std::invalid_argument for a wrong value or an unknown key.
civ::ExperimentConfig configFromJson(const nlohmann::json&);
void applyResetOptions(civ::ExperimentConfig&, const nlohmann::json&);
nlohmann::json configToJson(const civ::ExperimentConfig&);
civ::ExperimentConfig loadConfig(const std::string& path);
nlohmann::json rowToJson(const civ::MetricRow&);
nlohmann::json metricInfoJson();
