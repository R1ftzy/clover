#pragma once
#include "civ/world.hpp"

namespace civ {

struct WorldBuilder {
    static void build(World&, std::uint64_t seed);
    static Citizen person(World&, Rng&);  // new citizen with random traits, not yet added

private:
    static void land(World&, Rng&);
    static void places(World&, Rng&);
    static void people(World&, Rng&);
    static void homes(World&);
    static void stocks(World&);
};

}  // namespace civ
