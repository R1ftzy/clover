#pragma once
#include <condition_variable>
#include <memory>
#include <mutex>
#include <nlohmann/json.hpp>
#include <string>
#include <thread>

#include "civ/world.hpp"

// Owns one simulation and a thread that advances it. HTTP threads only take
// short locks to read a snapshot, so the browser never blocks the simulation long.
class Runner {
public:
    explicit Runner(civ::ExperimentConfig);
    ~Runner();
    Runner(const Runner&) = delete;
    Runner& operator=(const Runner&) = delete;

    nlohmann::json state();
    nlohmann::json map(int world);
    nlohmann::json history(int world, int sinceDay);
    nlohmann::json citizens(int world, const std::string& query, int limit);
    nlohmann::json citizen(int world, int id);
    nlohmann::json journal(int world, int limit);
    nlohmann::json control(const nlohmann::json& command);

private:
    void loop();
    nlohmann::json stateLocked() const;
    const civ::World& at(int world) const;

    std::mutex mutex_;
    std::condition_variable wake_;
    civ::ExperimentConfig config_;
    std::unique_ptr<civ::Simulation> sim_;
    bool playing_ = false, quit_ = false;
    int speed_ = 360;  // days per second
    std::thread thread_;
};

// Serves the API, and the built dashboard when webDir is not empty. Blocks.
int serve(civ::ExperimentConfig, const std::string& webDir, int port);
