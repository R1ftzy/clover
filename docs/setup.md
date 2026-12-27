# Setup and configuration

## Build

You need CMake 3.24+, Ninja, a C++20 compiler and Node.js 22+. The first configure step downloads nlohmann/json, cpp-httplib and Catch2 with fixed versions and checksums.

```
cmake -S . -B out -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build out
ctest --test-dir out --output-on-failure -j 6
cd web && npm ci && npm run build
```

Tested on Windows with clang 21 (LLVM-MinGW).

## Run

```
out/clover run   --years 100 --seed 1                # table on the screen
out/clover batch --years 50 --runs 20 --out b.json   # mean, median, sd, min, max
out/clover sensitivity --years 50 --runs 10         # change one assumption at a time
out/clover serve --web web/dist                      # dashboard on http://127.0.0.1:8130
```

| Option | Meaning |
|---|---|
| `--config FILE` | Experiment file, see below |
| `--seed N` | First random seed |
| `--years N` | Length of the run |
| `--population N` | People per world at the start, 20 to 20,000 |
| `--out FILE` | Write the result as JSON (`run`, `batch`, `sensitivity`) |
| `--runs N`, `--threads N` | Number of seeds and threads (`batch`, `sensitivity`) |
| `--step X` | Size of the change, 0.25 by default: each value × 0.75 and × 1.25 (`sensitivity`) |
| `--only NAME` | One setting, for example `params.birthChance` or `rules.taxRate` (`sensitivity`) |
| `--port N`, `--web DIR` | Port and dashboard folder (`serve`) |

## Experiment file

`configs/base.json` is an example. An unknown key is an error. Use JSON integers for seeds, day counts, population and other integer settings. The reader rejects decimals and out-of-range integers in these fields.

```json
{
  "seed": 1,
  "days": 36000,
  "params": { "population": 100, "foodNeed": 1.0 },
  "worlds": [
    { "preset": "capitalism", "name": "Capitalism", "expansion": 1.0 },
    { "preset": "communism", "name": "Communism", "planReportNoise": 0.1 }
  ]
}
```

- `params` holds the physical and human constants. They apply to all worlds.
- Each world starts from a preset and can change its rules.
- `engine/include/civ/config.hpp` lists every field with its default. [math.md](math.md) shows where the values act.
- `taxRate` works only in a world with a market. It is 0 by default.
- `ownership` + `allocation` must be `private` + `market` or `collective` + `plan`. Other pairs are refused.

## Compare fairly

Set `"pairedHealth": true` inside `params` to align health draws for the starting population across worlds with the same seed and initial people. Each citizen gets a daily stream keyed by seed, day and starting ID. The first draw determines mortality, the second illness onset and the third illness duration. Each world still computes its own risks.

Citizens born during the run can have different identities at the same ID. They use the sequential life stream. Social and economic decisions also remain sequential. Leave `pairedHealth` off (the default) to replay earlier experiments.

Never compare the systems with one run. Use `batch`, then `sensitivity`, and check whether the result stays. `sensitivity` changes one value at a time, so it does not find effects that need two changes. It skips values that are 0. Read also the assumptions in [architecture.md](architecture.md).
