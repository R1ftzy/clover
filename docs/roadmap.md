# Roadmap

| # | Milestone | Status |
|---|---|---|
| 1 | [Foundation](#milestone-1-foundation-done) | Done |
| 2 | [Economic depth](#milestone-2-economic-depth-done) | Done |
| 3 | [Citizen intelligence](#milestone-3-citizen-intelligence-next) | Next |
| 4 | [Politics](#milestone-4-politics) | To do |
| 5 | [Events](#milestone-5-events) | To do |
| 6 | [Visualization](#milestone-6-visualization-partly-started) | Partly started |
| 7 | [Large experiments](#milestone-7-large-experiments) | To do |

The open milestones are a plan. Details can change when the work starts.

[Proposed additions](#proposed-additions) cover experimental integrity and milestones 8–15. Discuss priorities in [issue-30](https://github.com/R1ftzy/clover/issues/6).

## Rules for every milestone

- Both worlds use the same engine. Only institutions, policies and explicit experiment settings differ.
- No outcome is coded. A mechanism can help or hurt either world.
- The same seed and config give the same run. The simulation runs without an LLM.
- Each measure comes from the real state and has a definition in [metrics.md](metrics.md).
- Each milestone ends with: all tests pass, no accounting error, a batch of 20 seeds, a sensitivity run for the new settings, updated docs, and a list of known limits.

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
| Output per person | 1.75 (0.09) | 2.05 (0.06) | 1.73 (0.07) | 1.73 (0.07) | 1.75 (0.09) |
| Short of food | 19 % (9) | 0 % | 16 % (8) | 4 % (3) | 13 % (10) |
| Inequality of consumption | 0.35 (0.02) | 0.01 (0.00) | 0.30 (0.03) | 0.25 (0.02) | 0.29 (0.06) |
| Happiness | 0.81 (0.02) | 0.90 (0.00) | 0.83 (0.02) | 0.85 (0.01) | 0.84 (0.03) |
| Hunger deaths, whole run | 3.6 | 0.7 | 2.5 | 2.7 | 10.1 |

Sensitivity: 103 changes of ±25 %, one at a time, 10 seeds, 50 years. No world died out. The order of the two worlds never changed for output, food shortage, inequality and happiness. It changed for population in 7 cases.

Do not read this as a result about the two systems. The gap comes from the rules we wrote, and the test changes numbers, not rules. Known limits:

- The planner solves its staffing problem exactly, gets honest reports and builds before a shortage. Milestone 4 adds false reports and corruption.
- Businesses do not forecast. The market is very sensitive to food productivity and to the stock that businesses hold.
- Credit does little by default: the interest rate stays at its lower limit of 1 %, and banks almost never fail.
- The quantity of money is fixed, so prices and wages in coins fall as the population grows.
- The sensitivity test changes one value at a time and skips values that are 0, such as the tax rate.

## Milestone 3: citizen intelligence (next)

Goal: what a person has lived through changes what they do.

**Memory and goals**
- [ ] Memories of important events: hunger, job loss, theft, help, a death in the family. They fade with time.
- [ ] Memories change trust, risk tolerance and choices. Today traits never change after birth.
- [ ] Goals drive behavior. Today `goal` is only a label. Goals: wealth, work, family, education, influence, housing, quality of life, helping others, survival.
- [ ] One utility-based choice for routine actions, with the reasons recorded for the decision history

**Relationships**
- [ ] Relationships with a strength that grows and fades; colleagues
- [ ] Rivals, from competition, theft and conflict. `aggression` gets an effect.
- [ ] Cooperation: people pool resources or start something together
- [ ] Moving to another town by choice, not only for a home or a partner

**Learning and health**
- [ ] Schools and hospitals as places with staff and inputs: private in the market world, public in the planned world
- [ ] Adults can learn and change occupation on purpose

**Crime**
- [ ] Theft between people, fraud and violence, with a chance to be caught and a cost
- [ ] The same crime rules in both worlds

**Optional LLM**
- [ ] One interface with three providers: none (default), local (Ollama or compatible), cloud
- [ ] Only for rare social and political choices. The rule decides when there is no answer in time.
- [ ] An LLM never touches accounting or time. Answers are stored with the run, so it can be repeated exactly.

New measures: crime, literacy, education, social mobility, poverty.

Done when: the same person with different memories chooses differently in a test, and runs without an LLM stay reproducible.

## Milestone 4: politics

Goal: people shape the rules they live under. Governance stays separate from the economy: each economy can run with each form of government.

**Opinions and government**
- [ ] Political opinions that come from experience, not from the name of the world
- [ ] Forms of government as a setting: elected, council, single ruler, none
- [ ] Parties, elections, approval, changes of leadership

**Policy**
- [ ] Laws that change real settings: taxes, support, wages, rations, plan targets, policing
- [ ] Each policy has a cost and acts only through the simulation

**Power and its abuse**
- [ ] False reports to the planner, and managers who gain from them
- [ ] Corruption and lobbying in both worlds
- [ ] A planner with limited knowledge, and businesses that can forecast. This removes known advantages of the planned world.
- [ ] Monopolies and the power to set prices or wages; wage negotiation

**Conflict**
- [ ] Strikes that stop real production, protests, movements
- [ ] Revolutions that can change the institutions

**Hybrid systems**
- [ ] Mixed ownership and mixed allocation, for example public basics with private factories. They are refused today.

New measures: approval, corruption, stability, protest frequency, participation.

Done when: both economies run with at least two forms of government, and a batch compares all four combinations.

## Milestone 5: events

Goal: the same shock hits both worlds, and each responds in its own way.

**Event system**
- [ ] A schedule in the experiment file: kind, day, strength, region, duration
- [ ] Equal conditions in both worlds: same day, place and strength. A test checks this.
- [ ] Random events from their own random stream

**Kinds of events**
- [ ] Nature: earthquake, flood, drought, wildfire, storm
- [ ] Biology: epidemic, pandemic, contaminated food
- [ ] Economy: supply interruption, loss of a resource, bank crisis. Recessions must come from the model and are only measured.
- [ ] Society: migration waves. Strikes and unrest come from milestone 4.

**Disease**
- [ ] Transmission through homes, work and friends; incubation, recovery, immunity and death
- [ ] Governments and people decide how to react, for example by staying at home

**Environment**
- [ ] Pollution, soil that loses fertility, limited water. Today only ore can run out.

New measures: pollution, resource depletion, soil quality, water availability, time to recover after a shock.

Done when: an epidemic with the same start runs in both worlds, and the count of infected, immune and dead people adds up every day.

## Milestone 6: visualization (partly started)

Goal: see, understand and control everything without the command line.

**Done early**
- [x] Colored map with details, filters and links to the owners
- [x] Charts by topic with a time range, and an explanation of each measure
- [x] Citizen search with family, work, traits and history
- [x] Play, pause, step, speed and new run

**World explorer**
- [ ] Zoom and move; layers for density, ownership, wealth, pollution and disease
- [ ] Roads and transport that change real travel cost
- [ ] Towns and districts with their own numbers

**People and analysis**
- [ ] Decision history: what a person chose, the alternatives and the reasons
- [ ] Wealth distribution as a chart, not only one number
- [ ] Compare runs, and show the spread of a batch

**Control**
- [ ] Event editor: kind, strength, region, day
- [ ] Experiment editor for all settings, with checks
- [ ] Save and load a simulation. A loaded run must continue with the same hashes.

Done when: a person can set up, run, save and compare an experiment in the browser only.

## Milestone 7: large experiments

Goal: thousands of citizens and many repeated runs, with results that others can check.

**Speed**
- [ ] Profile first, then optimize. Report the speed before and after.
- [ ] Target: 10,000 citizens per world. The time goal follows from the profile.
- [ ] The same hashes with any number of threads

**Experiments**
- [ ] SQLite store: seed, config, events, engine version, results
- [ ] Runs that can stop and continue
- [ ] Sensitivity runs that change several values together
- [ ] The same results on Windows and Linux, checked with hashes

**Reports**
- [ ] Comparison reports: mean, median, standard deviation, best and worst case, distributions
- [ ] Each report states its seeds, assumptions and uncertainty, and never concludes from one run
- [ ] Comparison of key patterns with real data, where good data exists

Done when: one command runs a stored experiment with 10,000 citizens and many seeds, and writes a report that another person can reproduce.

## Proposed additions

These proposals are open for discussion. The numbers give us a way to refer to each idea. Work on generational mobility could start as soon as milestone 3 records enough family history.

### Before milestone 3 — experimental integrity

- [ ] Count extinction at the end of each run. Include partial months in whole-run totals. Check that starting population plus births minus deaths equals the final count on days 29, 30 and 31.
- [ ] Reject fractional values for integer settings. Check that the dashboard and CLI reproduce the same run even for seeds above JavaScript's safe integer range.
- [ ] Define which random draws paired worlds share. Test that an unrelated illness in one world leaves a matched citizen's mortality draw unchanged. Each world still calculates risk from local conditions.

### Milestone 8 — counterfactual simulation

Use milestone 6 saves to branch a run on a chosen day. Keep one branch unchanged and change one policy in the other. Compare the difference within each seed before summarizing across seeds.

Done when two unchanged branches produce identical hashes, and a tax experiment reports how food shortage and employment diverge after the change.

### Milestone 9 — technology and innovation

Let people spend labor and materials on research. Firms and planners can adopt discoveries, train workers and automate tasks. Track how knowledge spreads and which workers lose jobs or change occupations.

Done when a report compares adoption costs, output per hour and displaced workers' earnings with a branch where the discovery was unavailable.

### Milestone 10 — international economics

Connect countries within each experimental world. Let transport costs, exchange rates, tariffs and sanctions affect trade. Test whether differences in relative production costs lead to specialization.

Done when every export matches an import or documented loss, payments reconcile across currencies, and a trade restriction can be compared with open trade.

### Milestone 11 — monetary economics

Add an optional monetary system with bank-created deposits, central bank rates and government borrowing. Keep the fixed-money economy as a baseline. Measure inflation with a published basket of goods.

Done when loans, repayments and government debt reconcile across balance sheets and a rate change can be traced through credit, prices and employment.

### Milestone 12 — generational mobility

Compare parents and children at the same age. Group families by wealth and track children's education, health, lifetime consumption and wealth rank. Report missing observations and early deaths separately.

Done when a transition table shows where children from each parental wealth group end up and how those probabilities change under different inheritance rules.

### Milestone 13 — endogenous institutions

Let citizens form, join, leave and dissolve cooperatives, unions and mutual aid groups. Members contribute time or resources and decide how to use them.

Done when a group can form without a scheduled event, its accounts balance through dissolution, and a report shows costs and benefits for members and nonmembers.

### Milestone 14 — cultural evolution

Let beliefs change through family, school, peers and media. Record exposure and subsequent choices so experiments can distinguish social influence from shared material conditions.

Done when a paired experiment can disable one channel and measure changes in beliefs and behavior across generations.

### Milestone 15 — scientific validation

Extend milestone 7's real-data comparisons. Choose historical periods for calibration and reserve others for testing. Specify competing behavioral rules, predictions and rejection thresholds before evaluating the reserved data.

Done when another researcher can reproduce the comparison from published data sources, settings and seeds, including uncertainty, failed predictions and limits on causal claims.
