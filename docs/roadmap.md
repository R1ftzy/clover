# Roadmap

## Milestone 1: foundation (done)

- [x] C++ engine, two worlds, 100 citizens each, seeded
- [x] Food, water, energy, materials, goods with input requirements
- [x] Jobs, wages, prices, businesses, bankruptcy, inheritance (market)
- [x] Plan, assignment, rations, common store (plan)
- [x] Birth, aging, illness, death, families, friends, gathering
- [x] Audit, state hash, journal
- [x] CLI, batch over seeds, HTTP API, basic dashboard
- [x] Build and 21 tests pass on Windows with clang 21
- [x] Dashboard checked in Edge
- [x] The market world no longer dies out: 0 of 20 seeds in 100 years (5 of 20 at the end of milestone 1)

## Milestone 2: economic depth (done)

- [x] New sites and homes from labor, materials and goods (investors or the plan)
- [x] Wear and repair
- [x] Rent, purchase, eviction (market) and a housing list (plan)
- [x] Bank: savings, loans, default, foreclosure, failure
- [x] Taxes with support for the poor and equal payments (off by default)
- [x] Theft from work and barter
- [x] `clover sensitivity`
- [x] 30 tests pass on Windows; no accounting error in any run

Means of the last year, 20 seeds (standard deviation in brackets). "Tax" is the market world with a tax of 20 %. "Easy credit" has a reserve of 2 % and loans up to 95 %.

| | Market, 100 years | Plan, 100 years | Market, 50 years | Market + tax, 50 years | Market + easy credit, 50 years |
|---|---|---|---|---|---|
| Population | 739 (84) | 851 (75) | 281 (24) | 287 (44) | 255 (53) |
| Real output per person | 1.75 (0.09) | 2.05 (0.06) | 1.73 (0.07) | 1.73 (0.07) | 1.75 (0.09) |
| Food insecurity | 19 % (9) | 0 % | 16 % (8) | 4 % (3) | 13 % (10) |
| Consumption Gini | 0.35 (0.02) | 0.01 (0.00) | 0.30 (0.03) | 0.25 (0.02) | 0.29 (0.06) |
| Happiness | 0.81 (0.02) | 0.90 (0.00) | 0.83 (0.02) | 0.85 (0.01) | 0.84 (0.03) |
| Hunger deaths, whole run | 3.6 | 0.7 | 2.5 | 2.7 | 10.1 |

Sensitivity: 103 changes of ±25 %, one at a time, 10 seeds, 50 years. No world died out. The order of the two worlds never changed for output, food insecurity, inequality and happiness. It changed for population in 7 cases.

Do not read this as a result about the two systems. The gap comes from the rules we wrote, and the test changes numbers, not rules. Known limits:

- The planner solves its staffing problem exactly, gets honest reports and builds before a shortage. Milestone 4 adds false reports and corruption.
- Businesses do not forecast. The market is very sensitive to food productivity and to the stock that businesses hold.
- Credit does little by default: the interest rate stays at its lower limit of 1 %, and banks almost never fail.
- The quantity of money is fixed, so prices and wages in coins fall as the population grows.
- The sensitivity test changes one value at a time and skips values that are 0, such as the tax rate.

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
