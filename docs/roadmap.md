# Roadmap

## Milestone 1: foundation (runs; calibration open)

- [x] C++ engine, two worlds, 100 citizens each, seeded
- [x] Food, water, energy, materials, goods with input requirements
- [x] Jobs, wages, prices, businesses, bankruptcy, inheritance (market)
- [x] Plan, assignment, rations, common store (plan)
- [x] Birth, aging, illness, death, families, friends, gathering
- [x] Audit, state hash, journal
- [x] CLI, batch over seeds, HTTP API, basic dashboard
- [x] Build and 21 tests pass on Windows with clang 21
- [x] Dashboard checked in Edge
- [ ] Calibration. 20 seeds, 100 years: the market world is empty at the end in 5 runs, the planned world in 0 runs.

Do not read that as a result about the two systems. Known limits:

- No new sites can be built. When the population passes about 250 to 300, all sites are full. In the market world wages then fall without end, prices reach the smallest value the engine allows, and the owners hold most money. Investment (milestone 2) is the missing answer.
- The planner solves its staffing problem exactly and nobody lies to it, so the planned world has fewer ways to fail.
- No parameter sensitivity runs yet.

## Milestone 2: economic depth

Housing market and allocation, building new sites (investment), infrastructure wear, taxes, banks and credit, black markets, parameter sensitivity runs.

## Milestone 3: citizen intelligence

Memories that change choices, goals that drive behavior, rivals, crime, optional LLM provider (Ollama, cloud, none).

## Milestone 4: politics

Governments, elections, laws, protests, corruption, false reports to the planner. Governance stays independent from the economic rules.

## Milestone 5: events

Event schedule with equal shocks for both worlds: drought, epidemic with real transmission, supply shocks.

## Milestone 6: visualization

Full world explorer, event editor, save and load, decision history.

## Milestone 7: large experiments

Profile, thousands of citizens, SQLite store for experiments, comparison reports.
