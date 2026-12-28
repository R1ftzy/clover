# Roadmap

| # | Milestone | Status |
|---|---|---|
| 1 | [Foundation](#milestone-1-foundation-done) | Done |
| 2 | [Economic depth](#milestone-2-economic-depth-done) | Done |
| 3 | [Citizen intelligence](#milestone-3-citizen-intelligence-in-progress) | In progress |
| 4 | [Cities](#milestone-4-cities) | To do |
| 5 | [Politics](#milestone-5-politics) | To do |
| 6 | [Money and markets](#milestone-6-money-and-markets) | To do |
| 7 | [Disasters and environment](#milestone-7-disasters-and-environment) | To do |
| 8 | [Health and plague](#milestone-8-health-and-plague) | To do |
| 9 | [Countries and trade](#milestone-9-countries-and-trade) | To do |
| 10 | [War](#milestone-10-war) | To do |
| 11 | [Technology](#milestone-11-technology) | To do |
| 12 | [Generations and culture](#milestone-12-generations-and-culture) | To do |
| 13 | [Visualization](#milestone-13-visualization-partly-started) | Partly started |
| 14 | [Large experiments and validation](#milestone-14-large-experiments-and-validation) | To do |

The open milestones are a plan. Details can change when the work starts.

Milestones 5, 6, 9 and 11 to 14 include the ideas that Sayan proposed in [pull request 7](https://github.com/R1ftzy/clover/pull/7). The old numbers changed: politics 4 → 5, events 5 → 7 and 8, visualization 6 → 13, large experiments 7 → 14.

## Large events

A **shock** comes from outside the model: a date in the experiment file, or a random draw. Both worlds get the same one. A **crisis** comes from what people, businesses and governments do. We never put a crisis on a date; we only build what can cause it, and measure it when it happens.

| Event | Type | What can cause it | What it can lead to | Milestone |
|---|---|---|---|---|
| Housing shortage, slums | Crisis | Growth, high rents, slow building | Crowding, illness, crime | 4 |
| Strike, protest, revolution | Crisis | Hunger, unfairness, lost trust | Lost output, new rules | 5 |
| Market crash | Crisis | Debt, prices far above earnings, panic selling | Bankruptcy, job loss | 6 |
| Bank run, recession, high inflation | Crisis | Bad loans, lost trust, too much new money | Lost savings, less trade | 6 |
| Shortage and black market | Crisis | Wrong plans, false reports, fixed prices | Queues, theft, corruption | 5, 6 |
| Earthquake, flood, storm, wildfire | Shock | Place, season, weather | Destroyed homes, migration | 7 |
| Drought, famine | Shock, then crisis | Weather and soil; famine depends on stocks and sharing | Hunger, unrest, war | 7 |
| Plague | Shock, then crisis | The first case; the spread depends on contacts | Deaths, few workers, closed towns | 8 |
| Trade shock, sanctions | Crisis | Conflict, dependence on one supplier | Shortages, new industries | 9 |
| War, civil war | Crisis | Scarcity, rivalry, fear, leaders | Deaths, ruins, refugees, debt | 10 |
| Collapse and recovery | Crisis | Several of these together | A smaller, poorer or changed society | 14 |

Events can start each other, for example drought → famine → unrest → war → refugees → plague. That chain is not written anywhere in the code: each link has its own cause and can fail.

## Rules for every milestone

- Both worlds use the same engine. Only institutions, policies and explicit experiment settings differ.
- No outcome is coded. A mechanism can help or hurt either world.
- The same seed and config give the same run. The simulation runs without an LLM.
- A shock hits both worlds with the same day, place and strength. A crisis is never on a schedule.
- Each large mechanism can be turned off, so that a run with it and a run without it can be compared.
- Each milestone names patterns of real life that the model should show, and reports honestly when it does not.
- Each milestone adds its own map layer, charts and event messages to the dashboard.
- Before writing something large, look for a free tool, model or data set that already does it. See [Reuse before building](#reuse-before-building).
- Each measure comes from the real state and has a definition in [metrics.md](metrics.md).
- Each milestone ends with: all tests pass, no accounting error, a batch of 20 seeds, a sensitivity run for the new settings, updated docs, and a list of known limits.

## Reuse before building

We write only what makes Clover special: the people, the institutions and the exact accounting. For the rest we first look at existing work. This list holds candidates, not decisions. Licences were checked in December 2026.

A tool enters the engine only if:

1. it gives the same result on each run, on Windows and Linux, and with any number of threads. If not, it stays outside the engine, for analysis or display;
2. its licence allows our use. MIT, BSD, Apache 2.0 and CC0 are simple. We do not copy GPL or AGPL code into the engine;
3. it is maintained, builds with our CMake setup, and is smaller than the problem it solves.

**Code**

| Need | Candidate | Milestone |
|---|---|---|
| Store runs and results | [SQLite](https://sqlite.org) (public domain) | 14, and saves in 13 |
| Analyse many runs quickly | [DuckDB](https://github.com/duckdb/duckdb) (MIT), [Apache Arrow](https://github.com/apache/arrow) (Apache 2.0) | 14 |
| Small save files | [Zstandard](https://github.com/facebook/zstd) (BSD) | 13 |
| Find slow code | [Tracy](https://github.com/wolfpld/tracy) (BSD) | 4, 14 |
| Many threads | [Taskflow](https://github.com/taskflow/taskflow) (MIT) or [oneTBB](https://github.com/uxlfoundation/oneTBB) (Apache 2.0) | 14 |
| A larger plan with limits | [HiGHS](https://github.com/ERGO-Code/HiGHS) (MIT) or [OR-Tools](https://github.com/google/or-tools) (Apache 2.0) | 4 to 9 |
| Fast routes on real roads | [RoutingKit](https://github.com/RoutingKit/RoutingKit) (BSD) | 4 |
| Stock exchange with buy and sell orders | [Liquibook](https://github.com/enewhuis/liquibook) (own BSD-like licence) | 6 |
| Weather and terrain noise | [FastNoiseLite](https://github.com/Auburn/FastNoiseLite) (MIT) | 7 |
| Optional thinking for rare choices | [Ollama](https://github.com/ollama/ollama) or [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT); outside the engine, answers stored | 3, 5, 10 |
| Sensitivity of many settings | [SALib](https://github.com/SALib/SALib) (MIT) | 14 |
| Fit settings to real data | [Optuna](https://github.com/optuna/optuna) (MIT) | 14 |
| Test for rare, very large events | [powerlaw](https://github.com/jeffalstott/powerlaw) (MIT) | 4, 6, 7, 10 |
| More kinds of charts | [Apache ECharts](https://github.com/apache/echarts) (Apache 2.0), only if Recharts is not enough | 13 |

**Models to learn from and to compare with**

| Topic | Work | Milestone |
|---|---|---|
| Disease | [Starsim](https://github.com/starsimhub/starsim) and [Covasim](https://github.com/starsimhub/covasim) (MIT). With the same contacts and settings, our curve must match theirs. | 8 |
| Economy | [Economic Simulation Library](https://github.com/INET-Complexity/ESL) (Apache 2.0) | 6, 9 |
| Wildfire | [Cell2Fire](https://github.com/cell2fire/Cell2Fire) (GPL: compare results only) | 7 |
| Small experiments | Sayan's list in [issue 6](https://github.com/R1ftzy/clover/issues/6): Sugarscape, El Farol, Schelling, Beer Game and others | 3 to 9 |

We checked general frameworks such as [Mesa](https://github.com/projectmesa/mesa) (Python) and [FLAME GPU 2](https://github.com/FLAMEGPU/FLAMEGPU2) (AGPL). We keep our own engine: it already works, it is exact, and it gives the same hashes each time. A move would mean writing all rules again.

**Real data for the "pattern to check"**

| Topic | Source | Milestone |
|---|---|---|
| Credit, crises, share and house prices since 1870 | [Macrohistory Database](https://www.macrohistory.net/data) | 6 |
| Wars and deaths in battle | [UCDP](https://ucdp.uu.se/downloads/) | 10 |
| Disasters | [EM-DAT](https://www.emdat.be): free for non-commercial use after registration; we must not publish copies | 7 |
| Population, income, health, trade | [World Bank Open Data](https://data.worldbank.org) | all |

Read the terms of each source before use. We store the script that downloads the data, not the data.

**Art:** the [City Kit Commercial](https://kenney.nl/assets/city-kit-commercial) by Kenney (CC0) has shops, offices and skyscrapers in the style of our houses. It is for milestones 4 and 13.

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

- The planner solves its staffing problem exactly, gets honest reports and builds before a shortage. Milestone 5 adds false reports and corruption.
- Businesses do not forecast. The market is very sensitive to food productivity and to the stock that businesses hold.
- Credit does little by default: the interest rate stays at its lower limit of 1 %, and banks almost never fail.
- The quantity of money is fixed, so prices and wages in coins fall as the population grows.
- The sensitivity test changes one value at a time and skips values that are 0, such as the tax rate.

## Milestone 3: citizen intelligence (in progress)

Goal: what a person has lived through changes what they do.

**Memory and goals**
- [x] Memories of important events: hunger, job loss, theft, help, a death in the family. They fade with time.
- [x] Memories change trust, risk tolerance and choices. The traits from birth stay as the base.
- [x] Goals drive behavior: wealth, work, family, housing, quality of life, helping others, survival. Each change of goal is recorded with its reason and the second choice.
- [ ] Two more goals: education (with the schools below) and influence (with milestone 5)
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

First results with memories and goals, 20 seeds, 100 years (standard deviation in brackets):

| | Market, off | Market, on | Plan, off | Plan, on |
|---|---|---|---|---|
| Population | 739 (84) | 764 (107) | 851 (75) | 881 (104) |
| Output per person | 1.75 (0.09) | 1.75 (0.07) | 2.05 (0.06) | 2.06 (0.06) |
| Short of food | 19 % (9) | 17 % (7) | 0 % | 0 % |
| Happiness | 0.81 (0.02) | 0.81 (0.02) | 0.90 (0.00) | 0.90 (0.00) |
| Trust in others | 0.50 (0.01) | 0.53 (0.02) | 0.50 (0.01) | 0.50 (0.01) |
| Theft from work | 5.3 (0.7) | 4.1 (0.7) | 6.7 (0.5) | 5.7 (0.6) |
| Hunger deaths, whole run | 3.6 | 8.0 | 0.7 | 0.5 |

The large measures hardly move. Trust rises in the market world. A likely cause is that shortages lead to more gifts, and each gift is a memory of help. No separate test has checked this yet.

Done when: the same person with different memories chooses differently in a test, and runs without an LLM stay reproducible.

## Milestone 4: cities

Goal: towns can grow into real cities, with a dense centre, suburbs and different districts.

**Land and buildings**
- [ ] Land value from the distance to work, services and people. The market pays it; the planner can use it or ignore it.
- [ ] Apartment blocks with many homes on one cell, up to towers. Height costs more materials, energy, building time and upkeep. Today a cell holds at most 6 homes.
- [ ] Tall buildings only where they pay for themselves (market) or where the plan needs them. No skyline is drawn by us.
- [ ] Demolition and rebuilding; old districts that decay or recover

**City work**
- [ ] Shops, offices and services as places with staff, inputs and customers
- [ ] Power lines, water pipes, sewage and waste, with a limit and a cost
- [ ] Roads, buses and rail that cost work and materials and change the real travel time; traffic jams

**People in the city**
- [ ] People move for work, rent, family or safety
- [ ] Crowding, noise and rent push people out. Slums and homelessness can appear.
- [ ] Police and fire services with real reaction times

**Speed for larger towns**
- [ ] Profile the engine, then reach 5,000 citizens in each world. Milestone 14 goes further.

New measures: land value, density, height of buildings, commuting time, homelessness, rent as a part of income.

Pattern to check: a few large and many small towns, and land that gets cheaper with the distance from the centre.

Done when: a run with 5,000 citizens forms at least one dense centre without a rule that places it, and a report explains the height of each tall building from its costs and demand.

## Milestone 5: politics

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
- [ ] Revolutions and coups that can change the institutions, or fail
- [ ] Police and prisons as a policy, with a cost in trust and in work

**Groups that people form** (from Sayan)
- [ ] Unions, cooperatives and mutual aid groups that people start, join, leave and close. Their accounts balance to the end.
- [ ] Media that report events, with mistakes and bias. People act on what they heard, not on the true state.

**Hybrid systems**
- [ ] Mixed ownership and mixed allocation, for example public basics with private factories. They are refused today.

New measures: approval, corruption, stability, protest frequency, participation.

Pattern to check: unrest rises with hunger and lost trust, not on a date.

Done when: both economies run with at least two forms of government, and a batch compares all four combinations.

## Milestone 6: money and markets

Goal: booms, crashes and inflation that come from decisions, not from a date.

**Money**
- [ ] Banks create deposits when they lend. A central bank sets rates and can lend to banks in need. The fixed quantity of money stays as an option. (Sayan)
- [ ] Government debt and bonds; a government can fail to pay
- [ ] Inflation from a published basket of goods (Sayan)
- [ ] Bankruptcy of a bank, bank runs, and insurance of deposits as a policy

**Asset markets**
- [ ] Companies with many owners: shares, dividends, new shares, takeovers
- [ ] A stock market with real orders from real citizens and businesses. Each trade has a buyer and a seller.
- [ ] A housing market with mortgages and speculation
- [ ] Expectations: some people look at earnings, some follow the price, some follow their friends. The shares of these groups are settings.
- [ ] Loans to buy shares, with forced sales when prices fall

**Insurance and pensions**
- [ ] Insurance against fire, illness and disaster; insurers can fail
- [ ] Savings for old age and pensions

**The planned world**
- [ ] Its own failures: wrong targets, hoarding, hidden shortages, queues, black markets
- [ ] A crisis of the plan is measured with the same numbers: output, jobs, unmet needs

New measures: inflation, interest rate, credit, share prices, price to earnings, largest fall from a peak, unmet demand.

Pattern to check: large falls are rare but far more frequent than a normal distribution gives, and recessions follow credit booms more often than calm times.

Done when: a crash happens in some seeds and not in others with no event in the schedule, each coin and share is accounted for, and the report shows the chain of causes.

## Milestone 7: disasters and environment

Goal: the same shock hits both worlds, and each responds in its own way.

**Event system**
- [ ] A schedule in the experiment file: kind, day, strength, region, duration
- [ ] Equal conditions in both worlds: same day, place and strength. A test checks this.
- [ ] Random events from their own random stream
- [ ] Several events at the same time
- [ ] Supply shocks: a site or a resource is lost, deliveries stop for some time (this tests how losses spread to others)
- [ ] A wave of new people who arrive at the border

**Weather and seasons**
- [ ] Seasons and weather that change harvest, energy need and illness
- [ ] Slow climate change as a setting

**Disasters**
- [ ] Earthquake, flood, drought, wildfire, storm and volcano, each with a footprint on the real map: rivers flood low land, fire spreads through forest
- [ ] Damage to buildings, roads, stocks and people. Repair competes with other work.
- [ ] Industrial accidents: a mine collapse, a fire, a failed dam or power plant. Poor upkeep raises the chance.

**Response**
- [ ] Warning, evacuation, rescue, shelter, emergency stocks and aid, decided by each government, business and family
- [ ] Rules for building safer homes, with their cost
- [ ] People remember a disaster and act on it later

**Environment**
- [ ] Pollution of air and water, soil that loses fertility, limited water, forest that is cut and grows again. Today only ore can run out.
- [ ] Food shortage that turns into famine or not, depending on stocks, prices, rations and transport

New measures: damage, deaths, days until recovery, pollution, resource depletion, soil quality, water availability.

Pattern to check: small disasters are frequent and large ones rare, and losses depend on wealth and preparation.

Done when: the same flood and the same drought run in both worlds, and a report compares deaths, cost and time to recover over 20 seeds.

## Milestone 8: health and plague

Goal: diseases that spread from person to person, and societies that react.

**Disease**
- [ ] Diseases as data: ways of spreading, incubation, illness, immunity, chance of death by age. From a cold to a plague.
- [ ] Transmission through homes, work, schools, transport and friends. Each infection has a known source.
- [ ] New variants; diseases from bad water, bad food, hunger and crowding
- [ ] Chronic illness, injuries, disability and mental health

**Care**
- [ ] Hospitals with a limited number of beds, staff and medicine. More patients than beds means more deaths.
- [ ] Medicine and vaccines that need research, production and trust

**Reactions**
- [ ] People stay at home, wear masks, flee or ignore the danger, from fear, trust and need for income
- [ ] Governments can test, isolate, close workplaces, close borders or do nothing. Each choice has a cost.
- [ ] Rumours and distrust that change what people do

**Long effects**
- [ ] Few workers after many deaths: wages, plans, farms and families change
- [ ] Orphans, lost skills and memories

New measures: cases, deaths, reproduction number, beds in use, immunity, lost working days.

Pattern to check: the curve of cases rises and falls in waves, and fear changes contacts before any order does.

Done when: a plague with the same first case runs in both worlds, and the count of healthy, infected, immune and dead people adds up every day.

## Milestone 9: countries and trade

Goal: several countries in each world, with their own people, governments and interests.

**Countries**
- [ ] Several countries on one map with borders, land and resources that differ. All countries of a world keep its type of economy.
- [ ] An optional third setup: market and planned countries as neighbours on one map. It is a separate experiment, because the two then affect each other.

**Trade**
- [ ] Trade between countries with transport costs, exchange rates and tariffs (Sayan)
- [ ] Sanctions and blockades
- [ ] Dependence: a country can lose a supplier that it needs

**People and diplomacy**
- [ ] Migration, border rules, refugees and money sent home
- [ ] Treaties, alliances, aid, threats and broken promises. Trust between countries has a memory.
- [ ] Spying and false information

New measures: trade balance, exchange rate, migration, dependence, trust between countries.

Pattern to check: near and large countries trade more with each other.

Done when: every export matches an import or a recorded loss, payments balance in each currency, and a trade ban can be compared with open trade.

## Milestone 10: war

Goal: wars that start for reasons, cost real lives and resources, and end.

**Why wars start**
- [ ] Leaders weigh gains, costs, fear, honour and support at home, with wrong information about the other side
- [ ] Causes from the model: scarcity, borders, broken treaties, old conflicts, a crisis at home
- [ ] A threat can work, and most conflicts end without a war

**How a war runs**
- [ ] Armies of real citizens. Each soldier leaves a job and a family.
- [ ] Weapons, food, fuel and transport come from the real economy, so a war can be lost by lack of supply
- [ ] Fronts, sieges, bombing, occupation and resistance, at the level of regions and not of single fights
- [ ] Damage to homes, workplaces and roads; deaths of soldiers and civilians

**The home front**
- [ ] War economy in both worlds: orders, debt, rations, drafted workers
- [ ] Support for the war, protest, desertion and propaganda
- [ ] Civil war, when a revolution finds two strong sides

**How a war ends**
- [ ] Victory, exhaustion, a peace deal or a change of government
- [ ] Reparations, lost land, refugees, veterans, trauma and rebuilding

New measures: deaths, share of output for the military, destroyed buildings, refugees, support for the war, length of wars.

Pattern to check: most wars are small and a few cause most of the deaths.

Done when: over 20 seeds some runs have a war and some do not, each death and each destroyed building is on record, and a report shows why each war began and ended.

## Milestone 11: technology

Goal: knowledge that people find, use, share and lose. The base is an idea from Sayan.

**Discovery**
- [ ] Research that costs work and materials, by firms, universities or the state
- [ ] Inventions build on earlier ones. Which one comes first is not fixed.
- [ ] Knowledge spreads through schools, trade and moving people. It can be lost when its people die.

**Use**
- [ ] Firms and planners decide if they adopt an invention, with cost and risk
- [ ] Machines and automation: some jobs disappear, others appear, people learn again
- [ ] Better farming, medicine, transport, clean energy and weapons

**Risk**
- [ ] New technology can bring new accidents, pollution, monopolies and stronger wars

New measures: output per hour, spread of inventions, research spending, jobs lost and created.

Pattern to check: a new technology spreads slowly, then fast, then slowly.

Done when: a report compares output, cost of adoption and the income of displaced workers with a run where the discovery was not available.

## Milestone 12: generations and culture

Goal: what families, schools and media pass on. The base is two ideas from Sayan.

**Generations**
- [ ] Compare parents and children at the same age: wealth, education, health (Sayan)
- [ ] Education, connections and wealth that parents give to children; inheritance rules as a policy
- [ ] Family size as a choice that depends on income, housing, education and safety. Aging societies.

**Culture**
- [ ] Beliefs and customs that spread through family, school, friends and media (Sayan)
- [ ] Groups with their own identity, language or religion; mixing, prejudice and conflict. No group is better or worse by a rule.
- [ ] Trust in strangers and in institutions, which grows slowly and breaks fast

**Daily life**
- [ ] Time for work, care, rest, friends and hobbies
- [ ] Gender, care work and equal or unequal pay as results that are measured

New measures: mobility between wealth groups, birth rate, age of the population, trust, spread of beliefs.

Pattern to check: births fall when education and income rise.

Done when: a table shows where the children of each wealth group end up under two inheritance rules, and one channel of influence can be turned off for comparison.

## Milestone 13: visualization (partly started)

Goal: see, understand and control everything without the command line.

**Done early**
- [x] Colored map with details, filters and links to the owners
- [x] Charts by topic with a time range, and an explanation of each measure
- [x] Citizen search with family, work, traits and history
- [x] Play, pause, step, speed and new run

**World explorer**
- [ ] 3D city that opens on zoom (on the branch `temp/3d-test`, in test)
- [ ] 3D buildings for the real density of milestone 4: blocks, offices, towers
- [ ] Layers for density, ownership, wealth, pollution, disease and war
- [ ] Disasters, fires, ruins, patients and armies on the map, from the real state only
- [ ] Towns and districts with their own numbers

**People and analysis**
- [ ] Timeline of large events with their causes and effects
- [ ] Decision history: what a person chose, the alternatives and the reasons
- [ ] Wealth distribution as a chart, not only one number
- [ ] Compare runs, and show the spread of a batch

**Control**
- [ ] Event editor: kind, strength, region, day
- [ ] Experiment editor for all settings, with checks
- [ ] Save and load a simulation. A loaded run must continue with the same hashes.
- [ ] Branch a run on a chosen day, change one thing and compare both branches (Sayan). Two unchanged branches must give the same hashes.

Done when: a person can set up, run, save and compare an experiment in the browser only.

## Milestone 14: large experiments and validation

Goal: many citizens and many repeated runs, with results that others can check against real life.

**Speed**
- [ ] Profile first, then optimize. Report the speed before and after.
- [ ] Targets: 10,000 citizens per world, then 100,000. The time goal follows from the profile.
- [ ] The same hashes with any number of threads

**Experiments**
- [ ] SQLite store: seed, config, events, engine version, results
- [ ] Runs that can stop and continue
- [ ] Sensitivity runs that change several values together
- [ ] The same results on Windows and Linux, checked with hashes

**Reports**
- [ ] Comparison reports: mean, median, standard deviation, best and worst case, distributions
- [ ] Each report states its seeds, assumptions and uncertainty, and never concludes from one run

**Validation** (Sayan)
- [ ] Compare each "pattern to check" with public data
- [ ] Use some historical periods to set the model and keep others for the test. Write down the predictions first.
- [ ] Publish the predictions that failed

**Chains of crises**
- [ ] Runs of several hundred years with all mechanisms on
- [ ] A report on collapse and recovery: which chains of events came before, and how often the same start did not end in a collapse

Done when: one command runs a stored experiment with 10,000 citizens and many seeds, and writes a report that another person can reproduce.
