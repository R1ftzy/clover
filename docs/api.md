# HTTP API

`clover serve` listens on 127.0.0.1 only. All answers are JSON. An error has the form `{"error": "..."}` with status 400, 404 or 500. `world` is the index of the world, 0 by default.

| Request | Answer |
|---|---|
| `GET /api/state` | Day, speed, and for each world: population, sites, homes, last measures, audit. A site has its cell, workers, stock, price, wage, condition and debt. A project has `building: true` and its progress. `homes` is `[cell, people]`, `houses` is `[home id, cell, residents]`, `camps` is `[cell, people without a home]`, `commutes` is `[home cell, site id, workers]` |
| `GET /api/map?world=` | Size and terrain. Sites are in `/api/state`, because new ones appear. Cell values: 0 water, 1 plain, 2 forest, 3 hill, +4 for homes |
| `GET /api/history?world=&since=` | Monthly rows after day `since` |
| `GET /api/metrics` | Key, label, unit and definition of each measure |
| `GET /api/citizens?world=&q=&limit=` | Living citizens, or a search by name or number (up to 500) |
| `GET /api/citizen?world=&id=` | One citizen: state, traits from birth (`traits`) and after memories and goal (`mind`), `memories`, the last 12 changes of goal with both scores (`decisions`), family, friends, home, savings, businesses, owned homes, history |
| `GET /api/journal?world=&limit=` | Last transactions, newest first (up to 2,000) |
| `POST /api/control` | Runs a command, then answers like `/api/state` |

`POST /api/control` needs `Content-Type: application/json`:

```json
{ "action": "play" }
{ "action": "pause" }
{ "action": "step", "days": 30 }
{ "action": "speed", "speed": 360 }
{ "action": "reset", "seed": 7, "population": 200, "days": 36000 }
```

`speed` is in days per second, 1 to 7,200. One `step` is at most 360 days.

State responses include both numeric `seed` and its exact decimal string `seedText`. JavaScript clients should display `seedText` and send it unchanged as `seed` on reset. Reset accepts a JSON integer or a string of decimal digits from 0 through 18446744073709551615. Invalid resets leave the current run unchanged.
