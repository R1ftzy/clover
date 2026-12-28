# Architecture

See also: [the maths](math.md), [measures](metrics.md), [setup and configuration](setup.md), [HTTP API](api.md), [roadmap](roadmap.md).

## Parts

```
web/      React dashboard. Reads the API. Holds no simulation logic.
app/      CLI, batch runner, HTTP server, JSON. Depends on the engine.
engine/   The simulation. C++20, no dependencies, no files, no network, no clock.
tests/    Catch2: calculations, world progress, reproducibility, API runner.
configs/  Experiment files.
```

The engine never calls anything outside itself. The app layer depends on the engine, and the dashboard depends on the API.

## One engine, two institutions

`World` owns all physical processes: production, building, wear, theft, barter, eating, health, birth, death, friendship, couples and gifts.
`Economy` (`engine/include/civ/world.hpp`) is the only part that differs. It has six functions:

| Function | Market (`market.cpp`) | Plan (`plan.cpp`) |
|---|---|---|
| `start` | Gives money to adults and sites to owners | Moves site output to the common store |
| `weekly` | Wages, dividends, prices, hiring, shopping, bank, rent, investment, tax | Deliveries, plan, assignment, rations, site supply, new sites, housing list |
| `settleEstate` | Family inherits money, savings, homes and businesses | Nothing to settle |
| `ownReward` | Share of future consumption that depends on own work | 0 |
| `commonReward` | 0 | 1 |

Both worlds start with the same map, people, traits and physical stocks. The builder does not read the rules, and a test checks this.
Hybrid rules are refused with an error, because no code supports them yet.
Political governance is not part of `Rules`. It will be a separate subsystem in milestone 4.

## Time

One step is one day. A year has 360 days and a month has 30.

- Every day: produce, gather, eat, health and death, births.
- Every 7 days: theft, the economy, wear and repair, gifts, food spoilage, motivation and mood.
- Every 30 days: friends, couples, pregnancies, one row of measures.

## Accounting

- Quantities are integers in thousandths. Money is an integer in millionths. No rounding error can create or destroy anything.
- Everything that owns something has one `Account`. Transfers go through `give`, `pay` and `trade`, which write a journal of the last 2,000 transactions.
- `World::audit()` checks for each resource: initial + produced - used as input - consumed - spoiled = what exists now. It also checks that the sum of money is constant, that no account is negative, that the deposits of the bank equal all savings and that its loans equal all debts.
- Production uses fixed proportions: labor, inputs and ore each limit output.

## Reproducibility

- The engine has its own random generator and distributions, because those of the standard library differ between compilers.
- Each subsystem has its own random stream.
- The engine uses only `+ - * /` and `sqrt` on floating-point numbers, and the build turns off fused multiply-add. Equal results on different platforms are the goal, but they are not tested yet.
- `World::hash()` covers the state that drives the simulation. The tests compare hashes of two runs with one seed.
- The batch runner stores results by seed, so the number of threads does not matter.

## Citizens

Citizens use rules and simple utility comparisons, not an LLM. They choose jobs, quit, wait for a better offer, spend or save, found businesses, share food, form couples and decide to have children.
Traits change these choices. So far, `aggression` has no effect, and `goal` is a label derived from the state.

Milestone 3 will add an optional decision provider (LLM) for rare social and political choices. The rule will stay as the default and as the fallback. There is no LLM code now.

## Assumptions that can influence a comparison

These are choices, not facts. Change them and test again before any conclusion.

1. **Effort.** Effort = (0.5 + 0.5 x health) x (0.4 + 0.6 x motivation). Motivation moves toward (ambition x own reward + altruism x common reward) / (ambition + altruism). Both traits have the same mean, so neither system starts with an advantage by design.
2. **Planner knowledge.** The planner sees the true mean productivity with an error of up to 10 %, and it plans every 28 days. There is no corruption and no false reporting yet.
3. **Planner competence.** The planner solves its staffing problem exactly. A real planner would not.
4. **Labor supply.** In the market, people without savings accept any wage. People with 90 days of savings ask for 1.2 times their basic needs.
5. **Business knowledge.** Businesses use simple rules for price, wage and staff. A good margin makes them produce more (`expansion`). They do not forecast. In a total shortage, `urgency` lets prices rise 30 % a week and wages 20 %. With slow steps (3 % and 2 %), the first test run died of thirst because wells could not attract workers.
6. **Retirement.** The plan guarantees rations, so people stop work at 65. In the market, people stop at 75 or when they have enough savings.
7. **Money.** The quantity of money is fixed. The bank lends coins that it holds and creates none. So growth causes falling prices and wages in coins.
8. **Building.** The costs of sites and homes, their wear and the repair needs are guesses. They are the same in both worlds.
9. **Couples.** Only couples of a woman and a man are modeled, because the couple is used for reproduction.
10. **Gathering.** Adults with a nearly empty pantry gather a little food and water from nature, in both worlds. It can keep a few dozen people alive, not a society.
11. **Planner and building.** The plan reserves up to 10 % of the workforce for building and adds a site before a sector is full. Investors react only when a profit is visible. This gives the plan foresight that the market does not have.
12. **Homes at the start.** Half of the families in the market world own their home. In the planned world nobody pays rent.
13. **One bank.** There is no competition between banks, no central bank and no deposit insurance.
14. **Black market.** It has two parts: theft from work (both worlds, same rule) and barter of rations (planned world). There is no police and no punishment, so nobody risks anything.
15. **Mines by hand.** A mine gives 25 % without energy, in both worlds.

## What we took from other projects

| Project | Useful idea | Our decision |
|---|---|---|
| [Concordia](https://github.com/google-deepmind/concordia) | Agents built from components with associative memory; a game master resolves actions stated in natural language | The engine resolves actions with rules. An LLM must never decide accounting or time. |
| [Mesa](https://mesa.readthedocs.io/latest/getting_started.html) | Activation orders (`do`, `shuffle_do`), a data collector | Buyers, job seekers and couples act in shuffled order. One metrics registry collects data. |
| [NetLogo BehaviorSpace](https://docs.netlogo.org/behaviorspace.html) | Repeated runs with a known seed per run | `clover batch` runs seeds N, N+1, ... |
| [MASON](https://cs.gmu.edu/~eclab/projects/mason/docs/notes.html) | Model separate from visualization; duplicatable results | The engine has no output code. Strict floating-point settings. |
| [Sugarscape](https://pressbooks.pub/intro2abm/?p=81) | Metabolism on a landscape; inequality and inheritance effects come from simple rules | No outcome is coded. Needs, land and local rules drive results. |
| [COMMONSIM](https://link.springer.com/article/10.1007/s43253-023-00110-0) | Multi-sector input-output production; coordination by needs, without money and without a central plan | We use an input table by sector. Its coordination by needs is a candidate for a third institution. |

This was a short study of public pages and abstracts, not of the source code of these projects. The Sugarscape, MASON and COMMONSIM rows rest on search summaries.

## Technology

- **Catch2, nlohmann/json, cpp-httplib**: fetched by CMake with fixed versions and checksums.
- **SQLite** is not used yet. A run is reproduced from its config and seed, and results go to JSON files. SQLite comes with stored experiments.
- The server listens on 127.0.0.1 only, because the API has no sign-in.

## The 3D city

The view draws the answer of `/api/state` with three.js. It has no effect on the simulation. It mixes 3D models with flat pixel people that turn to the camera.

The page starts with the flat map. The 3D code, models and materials load only when somebody zooms in: with the button, a double-click, or the scroll wheel after a click on the map. Zooming out past the farthest view leads back to the flat map. Only the land within 24 cells of the middle of the view exists; it is built again when the view moves 4 cells.

| File | Work |
|---|---|
| `city.ts` | Homes, workplaces, people on the roads, bridges, lamps, labels, camera, the drawing loop |
| `terrain.ts` | Heightmap, ground, water, plants |
| `layer.ts` | Draws all copies of a model at once |
| `roads.ts` | Roads on the borders between cells |
| `sprites.ts` | People: pictures that turn to the camera |
| `light.ts` | Cloud shadows, ambient occlusion, fog, haze, glow, depth of field, colour |
| `models.ts` | Loads the files in `web/public`; the scale of each kit |

From the state: homes and residents, tents (people without a home), workplaces, workers, condition, building progress, trips to work, and the kind of land in each cell. Decoration: roads, bridges, lamps, plants, heights, weather, floating lights, looks and pace of people, house models, and all land outside the map.

- **Size:** each model kit has one scale, so houses, trees and people fit each other. Homes get smaller only in a cell with more than 9 of them.
- **Heights:** each cell has a rough height: hills rise and water deepens with the distance to other land. A smooth curve (cubic B-spline) joins them, with 4 points in each cell. Cells in use and cells beside a road stay level at 0.
- **Ground:** each material has colour, normal, roughness, occlusion and height maps. Where two materials meet, the higher parts of each show first.
- **Air:** one pass at half the size computes screen-space ambient occlusion and the fog. The fog lies on the heightmap and is thicker in forests. It takes the shadow map and the cloud shadows at 12 places along each line of sight, which makes the sunbeams.

The light follows the renderer of ronik's Gen 5 recompilation project: bluish shade, crossing waves on the water, depth of field, highlights that roll off. The dark theme shows dusk.

Speed: a slow computer gets fewer pixels and plants step by step. "Light effects" turns fog, occlusion and lens effects off. A view that is not on the screen does not draw. With "reduce motion" in the system settings, nothing moves by itself. Without WebGL the flat map stays. Credits: [assets.md](assets.md).
