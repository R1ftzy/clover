#pragma once
// Own generator and own distributions: the standard library distributions differ
// between compilers, which would break reproducibility.
#include <cstdint>
#include <utility>
#include <vector>

namespace civ {

class Rng {
public:
    Rng() = default;
    // Each subsystem gets its own stream, so a draw in one does not shift another.
    Rng(std::uint64_t seed, std::uint64_t stream)
        : state_(mix(seed) ^ mix(stream * 0x9E3779B97F4A7C15ull + 1)) {}

    std::uint64_t next() {
        state_ += 0x9E3779B97F4A7C15ull;
        return mix(state_);
    }
    double uniform() { return static_cast<double>(next() >> 11) * 0x1.0p-53; }
    double uniform(double lo, double hi) { return lo + (hi - lo) * uniform(); }
    // Integer in [0, n). The bias is below n / 2^64.
    int below(int n) { return n <= 1 ? 0 : static_cast<int>(next() % static_cast<std::uint64_t>(n)); }
    bool chance(double p) { return uniform() < p; }
    // Bell-shaped value in (0, 1), mean 0.5: the mean of three uniforms.
    double trait() {
        const double a = uniform(), b = uniform(), c = uniform();
        return (a + b + c) / 3.0;
    }
    template <class T>
    void shuffle(std::vector<T>& v) {
        for (int i = static_cast<int>(v.size()) - 1; i > 0; --i) std::swap(v[i], v[below(i + 1)]);
    }
    std::uint64_t state() const { return state_; }

private:
    static std::uint64_t mix(std::uint64_t z) {
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ull;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBull;
        return z ^ (z >> 31);
    }
    std::uint64_t state_ = 0;
};

}  // namespace civ
