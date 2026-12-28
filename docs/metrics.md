# Measures

The engine writes one row per 30 days. `engine/src/metrics.cpp` holds these definitions, and the API and the dashboard show the same text.

| Key | Measure | Unit | Definition |
|---|---|---|---|
| `population` | Population | people | Number of living citizens. |
| `births` | Births | per month | Children born in the month. |
| `deaths` | Deaths | per month | Citizens who died in the month, all causes. |
| `hunger_deaths` | Deaths from hunger or thirst | per month | Deaths in the month with cause hunger or thirst. |
| `infant_deaths` | Infant deaths | per month | Deaths in the month before the first birthday. |
| `age_at_death` | Mean age at death | years | Mean age of everybody who died in the last 10 years. It is not a life expectancy: it depends on the age structure. |
| `real_gdp` | Real output | base coins per day | Value added: (sum over resources of (produced or gathered - used as input) x base price + building and repair work) / 30. Building work counts at base cost: labor 2.50 per effective day plus its inputs; repairs count at the value of their goods. Base prices are fixed: food 1, water 0.15, energy 0.30, materials 0.80, goods 2.50. |
| `real_gdp_per_capita` | Output per person | base coins per day | Real output / population. |
| `productivity` | Productivity | base coins per worker-day | Real output of the month / worker-days present. |
| `unemployment` | Unemployment | share | People who look for work or wait for an assignment / (those people + employed people). |
| `food_stock_days` | Food stock | days | All food in the world / daily food need of the population. |
| `food_insecurity` | Short of food | share | Share of citizens who ate less than 90 % of their food need in the month. |
| `median_wealth` | Median wealth | base coins | Median over adults of: (cash + savings) / price level + pantry at base prices + property owned (cash / price level + stock at base prices + base building cost x condition or progress - debt / price level), not below 0. Price level = cost of one day of basic needs at market prices / at base prices; 1 without a market. |
| `wealth_gini` | Inequality of wealth | 0 to 1 | Gini coefficient of adult wealth: sum((2i - n - 1) x_i) / (n sum(x_i)), x sorted ascending. |
| `consumption_gini` | Inequality of consumption | 0 to 1 | Gini coefficient over citizens of monthly consumption at base prices / need share (child under 14 = 0.6). |
| `happiness` | Happiness | 0 to 1 | Mean of 0.30 min(nutrition, hydration) + 0.20 health + 0.20 comfort + 0.15 belonging + 0.15 (1 - stress). The weights are an assumption and are the same in both worlds. |
| `health` | Health | 0 to 1 | Mean health of living citizens. |
| `motivation` | Motivation to work | 0 to 1 | Mean motivation of adults who work. Effort = (0.5 + 0.5 x health) x (0.4 + 0.6 x motivation). |
| `food_price` | Food price | coins | Mean asking price of open food businesses. Not applicable without a market. |
| `mean_wage` | Mean wage | coins per day | Mean wage over employed citizens. Not applicable without a market. |
| `open_sites` | Working sites | sites | Production sites with at least one worker. |
| `workplaces` | Workplaces | people | Worker capacity of all finished sites that are not exhausted, open or closed. |
| `condition` | Condition of sites | 0 to 1 | Mean condition of finished production sites. Output is proportional to it. |
| `investment` | Investment | base coins per day | Building and repair work of the month at base cost / 30. |
| `homeless` | Homeless | share | Share of citizens without a home. |
| `places_per_person` | Housing places per person | places | Places in all homes / population. |
| `rent` | Rent | coins | Mean rent per person and four weeks over homes that are let or empty. Not applicable without a market. |
| `interest_rate` | Loan interest | share | Yearly rate of a new loan. Not applicable without a market. |
| `debt` | Debt | days of output | All loans / price level / real output per day. Not applicable without a market. |
| `bank_failures` | Bank failures | per month | Times in the month that savers lost money because the bank owed more than it had. Not applicable without a market. |
| `informal_trade` | Barter | base coins per day | Rations that people swapped directly, both sides at base prices / 30. |
| `theft` | Theft from work | base coins per day | Output that workers took home without permission, at base prices / 30. |
| `trust` | Trust in others | 0 to 1 | Mean trust of adults after memories: the trait from birth, less after hunger, theft or lost savings, more after help. |

## Formulas

Real output, with base prices $\bar p$ (food 1, water 0.15, energy 0.30, materials 0.80, goods 2.50):

$$\text{real output} = \frac{1}{30}\left(\sum_r \bar p_r\,(\text{produced}_r - \text{input}_r) + \text{building} + \text{repair}\right)$$

Building is progress × base cost (labor × 2.50 + materials × 0.80 + goods × 2.50). Repair is the goods used × 2.50.

Gini coefficient of $n$ values sorted from small to large:

$$G = \frac{\sum_{i=1}^{n} (2i - n - 1)\,x_i}{n \sum_{i=1}^{n} x_i}$$

Its largest possible value is $(n-1)/n$. It is 0 when the total is 0.

Wealth in base coins, with price level $\lambda$ (cost of one day of basic needs at market prices / at base prices, 1 in the plan):

$$W = \max\left(0,\; \frac{\text{cash} + \text{savings}}{\lambda} + \sum_r \bar p_r\,\text{pantry}_r + \sum_{\text{own sites, homes}}\left(\frac{\text{cash} - \text{debt}}{\lambda} + \sum_r \bar p_r\,\text{stock}_r + \text{base building cost} \cdot K\right)\right)$$

$K$ is the condition, or the progress of a project. Sites and homes in the planned world have no owner, so they are nobody's wealth. This makes wealth hard to compare between the worlds.

## Batches

`clover batch` takes the mean of the last 12 monthly rows of each run. Over the runs it then reports mean, median, minimum, maximum and the sample standard deviation:

$$s = \sqrt{\frac{1}{n-1}\sum_{i}(x_i - \bar x)^2}$$

Batch and sensitivity reports count a run as extinct when nobody is alive on the final day. The last-year population average can still be positive. Whole-run births, deaths and hunger or thirst deaths include the final partial month. Monthly averages use completed months only. Before day 30 there are no monthly observations.
