# The maths

This page gives every rule that drives the simulation, with the default values. The code is in `engine/src/`. All physical and human constants are the same in both worlds. Only the sections "Market" and "Plan" differ.

Notation: $[x]_a^b$ limits $x$ to the range $a$ to $b$. $x \mathrel{+}= y$ means that $y$ is added to $x$. A year has 360 days.

## 1. Units and accounting

- Quantities are integers in 1/1,000 of a unit. Money is an integer in 1/1,000,000 of a coin.
- The cost of quantity $q$ at price $p$ per unit is $\lfloor p\,q \rfloor$ in the smallest money unit.

For each resource $r$, on every day:

$$\text{initial}_r + \text{produced}_r - \text{input}_r - \text{consumed}_r - \text{spoiled}_r = \sum_{\text{accounts}} \text{stock}_r$$

$$\sum_{\text{accounts}} \text{money} = \text{constant}, \qquad \text{every stock and balance} \ge 0$$

$$\text{bank deposits} = \sum_{\text{citizens}} \text{savings}, \qquad \text{bank loans} = \sum_{\text{sites, homes}} \text{debt}$$

`World::audit()` checks these equations exactly, without a tolerance. Gathered food and water count as produced. Materials and goods used for building and repair count as input. A loan moves coins that the bank already holds; it creates no money.

## 2. Random numbers

The generator is SplitMix64. With 64-bit overflow:

$$s \mathrel{+}= \text{0x9E3779B97F4A7C15}, \qquad \text{output} = \text{mix}(s)$$

- Each subsystem (land and people, life, social, economy) has its own stream from the seed.
- A uniform number uses the top 53 bits: $u = \lfloor \text{output}/2^{11} \rfloor \cdot 2^{-53}$.
- A trait is the mean of three uniform numbers. Its mean is 0.5 and its standard deviation is $1/6$.

## 3. Production

Resources: food, water, energy, materials, goods.

| Output | Per effective worker-day $A_r$ | Inputs per unit $a_{r,i}$ | Sites per 100 people | Workers per site |
|---|---|---|---|---|
| Food | 7 | 0.5 water | 8 | 8 |
| Water | 40 | none | 3 | 6 |
| Energy | 15 | 0.1 materials | 2 | 6 |
| Materials | 6 | 0.2 energy | 3 | 8 |
| Goods | 3 | 0.5 energy, 1.0 materials | 5 | 10 |

These are the sites at the start. Section 8 shows how new ones are built. Each mine holds 1,000,000 units of ore.

Labor at site $s$ is the sum over the workers who are not ill:

$$L_s = \sum_{c} e_c \, k_c \, d_{c,s}$$

| Term | Formula |
|---|---|
| Effort | $e = (0.5 + 0.5\,\text{health})(0.4 + 0.6\,\text{motivation})$ |
| Skill | $k = (0.7 + 0.6\,\text{education})(1 + 0.2\min(1, \text{days in this sector}/1080))$ |
| Commute | $d = \max(0.6,\; 1 - 0.008\,\text{distance in cells})$ |

Output uses fixed proportions (Leontief), where $Q_s$ is the land or ore quality and $K_s$ is the condition of the site (section 8):

$$Y_s = \min\left(L_s A_r Q_s K_s,\; \min_i \frac{\text{stock}_i}{a_{r,i}},\; \text{ore left}\right)$$

$Q_s$ is 0.8 to 1.2 for farms and 0.9 to 1.1 for other sites.

**Mines by hand.** A mine without energy still makes $0.25\,L_s A_r Q_s K_s$. Energy needs materials and mines need energy, so without this rule a world that runs out of both could never start again.

The manager estimates output per worker, before input limits, with a moving average: $\hat y \mathrel{+}= 0.05\,(\text{output per present worker} - \hat y)$.

## 4. Needs and the body

An adult needs 1 food, 1 water and 0.3 energy per day. A child under 14 needs 0.6 of that. $\sigma$ is this need share (1 or 0.6).

If a pantry cannot cover the whole household, everybody in it gets the same part of their need. $m_r$ is the part of the need that a person got.

**Goods.** A household uses 1/20 of its goods stock per day. With $g$ goods per need share:

$$\text{comfort} \mathrel{+}= \frac{1}{60}\left(0.5\,\frac{g}{g+0.2} + 0.2\,m_{\text{energy}} + 0.3\,\text{space} - \text{comfort}\right)$$

Space is defined in section 8. It is 0 for a homeless person.

**Daily change of the body:**

$$\text{nutrition} \mathrel{+}= \frac{m_{\text{food}} - \text{nutrition}}{20}, \qquad \text{hydration} \mathrel{+}= \frac{m_{\text{water}} - \text{hydration}}{4}$$

With $f = \min(\text{nutrition}, \text{hydration})$ and age in years:

$$\text{health} \mathrel{+}= \frac{1}{40}\left((0.2 + 0.8f)\,\Big[1 - \tfrac{\text{age}-50}{100}\Big]_{0.5}^{1} \cdot i \cdot (0.85 + 0.15\,\text{space}) \;-\; \text{health}\right)$$

$i$ is 0.6 during an illness and 1 otherwise. An illness starts with a daily chance of $(2 - \text{health})/720$ and lasts 5 to 29 days.

**Gathering.** An adult whose pantry holds less than two days of need gathers from nature. The daily limit is $1.5\,t$ food and $6\,t$ water, with $t = 0.5 + 0.5\,\text{health}$, divided by 7 for people with a job. All people together find at most 0.03 food per land cell per day.

**Spoilage.** All food stocks lose 2 % per week.

## 5. Death

The daily chance of death is the sum of three parts:

$$h = \frac{M(\text{age})}{360}\,\big(1 + 2(1 - \text{health})\big) + 0.04\,z(\text{nutrition})^2 + 0.25\,z(\text{hydration})^2, \qquad z(x) = \max(0,\; 1 - 2x)$$

$M$ is the yearly base risk, with straight lines between these points:

| Age | 0 | 1 | 5 | 30 | 50 | 60 | 70 | 80 | 90 | 100 | 115 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Risk | 0.02 | 0.004 | 0.002 | 0.003 | 0.007 | 0.015 | 0.035 | 0.09 | 0.22 | 0.5 | 1 |

These values are assumptions, not a fit to real data.

## 6. Mind

The next two changes happen once a week.

$$\text{motivation} \mathrel{+}= 0.1\left(\frac{\text{ambition}\cdot R_{own} + \text{altruism}\cdot R_{common}}{\text{ambition} + \text{altruism}} - \text{motivation}\right)$$

- $R_{own}$ is the share of a person's future consumption that depends on their own work.
- $R_{common}$ is the share of their output that goes to everybody.

| | $R_{own}$ | $R_{common}$ |
|---|---|---|
| Market | $\dfrac{w}{w + o + 7m/360}$ | 0 |
| Plan | 0 | 1 |

$w$ is the income from work this week, $o$ is other income this week and $m$ is money. $R_{own}$ is 1 for a person who has nothing.

$$\text{stress} \mathrel{+}= 0.2\big(\min(1,\; 0.6(1-f) + 0.3\,[\text{jobless}] + 0.2\,[\text{ill}] + 0.3\,E\,m_{\text{death}}) - \text{stress}\big)$$

$$\text{happiness} = 0.30f + 0.20\,\text{health} + 0.20\,\text{comfort} + 0.15\,\text{belonging} + 0.15(1 - \text{stress})$$

$$\text{belonging} = \min(1,\; 0.5\,[\text{partner or guardian}] + 0.125 \cdot \text{living friends})$$

**Education**, once a week from age 6 to 15:

$$\text{education} \mathrel{+}= 0.004\left(\Big(0.5\,\text{guardian's education} + 0.5\,\tfrac{\text{ambition} + \text{patience}}{2} + 0.05\Big) f - \text{education}\right)$$

### Memories

Each person has one strength $m_k$ from 0 to 1 for each kind of memory $k$. When something happens with force $x$:

$$m_k \mathrel{+}= (1 - m_k)\,x$$

Once a week each memory fades: $m_k \mathrel{\cdot}= 2^{-7/(360\,Y)}$, with $Y$ = `memoryYears` (3), the time until it is half as strong.

| Memory | When | Force $x$ |
|---|---|---|
| Hunger | each week with nutrition below 0.8 | $0.6\,(0.8 - \text{nutrition})$ |
| No work | each fourth week in a row without work | 0.2 |
| No home | each week | 0.04 |
| Theft | a worker steals from the person's business | 0.05 |
| Lost savings | the bank fails, or takes a property | 0.5, or 0.4 |
| Help | each gift of food or water | 0.1 |
| A death | partner or child, parent, friend | 0.8, 0.4, 0.2 |

The traits from birth never change. Choices use a second set, the mind. With $E$ = `memoryEffect` (1) and $G$ = `goalEffect` (1):

$$\text{mind} = \Big[\text{traits} + E\sum_k m_k\,\Delta_k + G\,\Delta_{\text{goal}}\Big]_0^1$$

| $\Delta$ | Ambition | Risk | Altruism | Sociability | Patience | Trust |
|---|---|---|---|---|---|---|
| Hunger | | -0.2 | | | +0.2 | -0.1 |
| No work | +0.1 | -0.2 | | | +0.1 | |
| No home | +0.1 | | | | +0.1 | -0.1 |
| Theft | | | -0.2 | | | -0.4 |
| Lost savings | | -0.4 | | | | -0.3 |
| Help | | | +0.2 | +0.1 | | +0.3 |
| A death | | -0.1 | | -0.15 | | |
| Goal: survive | | | -0.3 | | +0.3 | |
| Goal: find work, or get a better home | | | | | +0.2 | |
| Goal: start a family | | | | +0.2 | | |
| Goal: acquire wealth | +0.15 | +0.1 | | | +0.15 | |
| Goal: help others | | | +0.2 | | | |
| Goal: improve quality of life | | | | | -0.2 | |

The mind changes work motivation, theft, gifts, barter, weekly spending, the search for a better job, investments, new businesses and new friends. In the planned world some of these choices do not exist, so memories have fewer ways to act there. Partners are still matched by the traits from birth.

### Goals

Each week a person scores each goal and takes the highest. The present goal gets 0.1 extra, so that small changes do not matter. $f$ is as above.

| Goal | Score |
|---|---|
| Survive | $3(1-f) + 0.3\,E\,m_{\text{hunger}}$ |
| Find work (only without work) | $0.8 + 0.2\,E\,m_{\text{no work}}$ |
| Get a better home | $0.9(1-\text{space}) + 0.3\,E\,m_{\text{no home}}$ |
| Start a family (single and 18 to 44, or a couple that wants another child) | $0.35 + 0.35\,\text{sociability} - 0.3\,E\,m_{\text{death}}$ |
| Acquire wealth | $0.8\,\text{ambition} + 0.2\,E\,(m_{\text{hunger}} + m_{\text{no work}})$ |
| Help others | $0.8\,\text{altruism} + 0.3\,E\,(m_{\text{help}} - m_{\text{theft}})$ |
| Improve quality of life | $0.2 + 0.4(1-\text{comfort})$ |

Children under 16 can only choose survive or quality of life, and a goal does not change their mind. Two goals also act directly: a person who wants a family looks for a partner and has children with a chance times $1 + 0.5G$, and others with $1 - 0.2G$. A person who looks for work accepts a wage 30 % lower.

With $E = G = 0$ a run gives the same hashes as before milestone 3. All numbers in this section are assumptions, not a fit to real data.

## 7. Family and friends

Once a month, for each adult of 18 or older:

- **Friends.** The chance to approach somebody is $0.15 \cdot \text{sociability}$. The other person accepts with a chance equal to the mean trust of both. The limit is 8 friends.
- **Couples.** A single person under 50 looks with a chance of 0.06. They compare 12 random people. A match needs a closeness above 0.75, where closeness is 1 minus the mean difference in ambition, altruism, sociability and patience. The age difference is at most 12 years, and close family is excluded.
- **Children.** A woman under 43 with a partner becomes pregnant with a chance of 0.045 if the couple has fewer living children than the mean of their wishes, if $f > 0.9$, and if the pantry holds more than 4 days of food and water. A birth follows after 270 days.

Each trait of a child is half the mean of the parents and half a new random trait.

**Gifts.** Each week, a person with less than 3 days of food or water asks family first, then friends. A donor keeps 5 days for their own household. The donor agrees with a chance of altruism, plus 0.4 for family.

## 8. Building, wear and homes

All of this is the same in both worlds. The economies only decide what to build and who lives where.

**Projects.** A project turns labor and goods into a new site or a home. The three inputs are used in proportion to progress.

| Target | Labor (effective worker-days) | Materials | Goods | Most builders |
|---|---|---|---|---|
| Site | 400 | 200 | 60 | 8 |
| Home for 4 people | 60 | 40 | 10 | 4 |

$$\Delta\text{progress} = \min\left(\frac{L}{\text{labor}},\; \frac{\text{materials at the project}}{\text{materials needed}},\; \frac{\text{goods at the project}}{\text{goods needed}},\; 1 - \text{progress}\right)$$

The place is the best of 120 random suitable cells near a town: fertility (farms only) minus 0.008 per cell of distance. Mines need hills, farms need plain or forest.

**Wear.** Condition $K$ goes from 1 (new) to 0.05 (ruin). Each year a site loses 0.10, or 0.05 without workers, and a home loses 0.03. Repair uses goods: 60 goods bring a site, and 12 goods a home, from 0 to 1.

**Space.** For a person in a home with $n$ residents:

$$\text{space} = \min\left(1,\; \frac{\text{places} \cdot \min(1, K + 0.2)}{n}\right)$$

**Theft from work.** Each week, a worker takes one day of their output home with this chance. Mines are excluded.

$$P = 0.10\,(1 - \text{altruism})(1 - \text{trust})\big(1 + 2(1 - f)\big)$$

## 9. Market

This section runs once a week. $C_r = \sum_i a_{r,i}\,P_i$ is the input cost at mean market prices $P_i$. The margin of a business with price $p$ and wage $w$ is:

$$\mu = p - C_r - \frac{w}{\hat y}$$

A mine compares this cost with work by hand, $w/(0.25\,\hat y)$, and uses the cheaper way.

**Demand.** $\hat D \mathrel{+}= 0.25\,(D - \hat D)$, where $D$ is (sold + unmet) per day. $u$ is the unmet share of that demand. Stock cover is $T = \text{stock}/\hat D$, and the target $T^*$ is 20 days.

**Price.**

$$\delta = 0.03\left[\frac{T^* - T}{T^*}\right]_{-3}^{1}, \qquad p \mathrel{\times}= \begin{cases} 1 + \max(\delta, 0) + 0.27\,u & u > 0 \\ 1 - 0.03 & u > 0,\ D < 0.1\,\hat y \\ 1 + \max(\delta, 0.27\,(T^* - T)/T^*) & \mu \le 0,\ T < T^* \\ 1 & \delta < 0,\ \mu \le 0,\ T < 3T^* \\ 1 + \delta & \text{otherwise} \end{cases}$$

The factor 0.27 is price step × (urgency − 1) = 0.03 × 9. The lines are:

1. Buyers find empty shops, so the price rises.
2. The price has driven nearly all buyers away, so it falls. This line goes before line 1.
3. Stock runs out but production would lose money, so the price moves up to the cost.
4. A business does not sell below cost unless its stock is very large.

A price cannot exceed all the money in the world. If no business in a sector is open, its reference price rises by 30 % per week while people with money look for the product, and falls by 3 % otherwise.

**Wage**, with $v$ = empty jobs / wanted jobs:

$$\frac{\Delta w}{w} = \begin{cases} 0.02\,\big(1 + 9\,v \min(1, \mu/p)\big) & \text{empty jobs and } \mu > 0 \\ -0.01 & \mu < 0 \\ -0.005 & \text{no empty jobs and unemployment} > 8\,\% \\ 0 & \text{otherwise} \end{cases}$$

**Staff.** The wanted output rises with the margin, which is how competition pushes prices toward cost:

$$O = \max\left(0,\; \hat D\,\Big(1 + [\mu/p]_0^1\Big) + \frac{T^*\hat D - \text{stock}}{30}\right), \qquad n = \left\lceil \min(O/\hat y,\ \text{capacity}) \right\rceil$$

$n$ is also limited to the staff that two weeks of cash can pay. A business with a loss and more than 10 days of stock cuts one worker.

**Owner.** The buffer $B$ is 30 days of wages and inputs. The owner takes half of the cash above $B$. If cash falls below $B/3$ and $\mu > 0$, the owner puts in up to a third of their own money. A business without workers and sales for 8 weeks closes.

**Workers.** $b$ is the price of one day of basic needs and $S$ is savings in days of $b$.

- The lowest accepted wage is $1.2\,b\min(1, S/90)$.
- An offer is worth $w \cdot d \cdot 1.1^{[\text{same sector}]}$, with the commute term $d$ from section 3.
- A person with a job looks around with a weekly chance of $0.05 + 0.15\,\text{ambition}$ and moves for more than 1.1 times the current wage.
- People stop work with savings of more than 10 years, or 1 year from age 65. Everybody stops at 75.

**Shopping.** Partners first share their cash and savings equally. Buyers come in random order and buy from the cheapest seller upward: water, food, then energy, up to 14 days of need. The weekly budget for goods is money × $7/(60 + 240\,\text{patience})$. Businesses buy inputs for 14 days.

**New businesses.** Every fourth week, each closed site with a positive expected margin can find a founder. The capital is 60 days of wages for one worker and 60 days of inputs for two. A founder needs 1.5 times that capital and acts with a chance of $\text{risk} \cdot \text{ambition}$.

**Bank.** There is one bank. People keep cash for three weeks of basic needs and rent, plus their weekly budget for goods. Cash above 1.5 times that goes to the bank. The savings part of $S$ and of all budgets includes deposits.

- A loan is possible while cash after the loan is at least 20 % of the deposits.
- A loan runs 10 years with 13 payments a year. With debt $B$, yearly rate $\rho$ and $k$ payments left, a payment is $B/k + B\rho \cdot 28/360$.
- After 3 missed payments in a row, the bank takes the property. It sells it to the richest adult for at most half the building value, and writes off the rest.
- The rate starts at 5 %. Every four weeks it rises by a tenth when cash is below 30 % of the deposits, and falls by a twentieth when it is above 50 %. The limits are 1 % and 25 %.
- Savers get half the loan rate on the lent part of the deposits. They also get a quarter of the bank's own capital above 10 % of the deposits.
- If cash + loans < deposits, the bank has failed. Every saver loses the same share, so that both sides are equal again.

**Rent and homes.** Every four weeks:

- At the start, a family owns its home with a chance of 50 %. A business owner owns the others.
- Rent is per person. It rises by 4 % if the home is full and some family that could pay found nothing. It falls by 4 % if the home is half empty or the rent came late.
- A family that cannot pay 3 times in a row is evicted. Close family takes people in, up to twice the places of the home.
- A family looks for a home when it is homeless or crowded. A family that lives with relatives looks with a chance of 10 %. It pays at most 40 % of its wages plus 1/24 of its savings, and takes the lowest sum of rent and commuting cost.
- A tenant family buys its home with a chance of 5 % if it can pay. The price is the larger of the building value and 8 years of rent. A loan can cover 60 % of it, if the payment is below 35 % of the wages.

**Investment.** Every four weeks, for each kind of site and for homes, investors compare the yearly return with the cost of the project (at market prices, plus 15 %):

$$\frac{\text{yearly profit}}{\text{cost}} \ge \rho + 0.05 + 0.25\,(1 - \text{risk})$$

- The yearly profit of a site is its margin at market prices, with 70 % of its workers. That of a home is its full rent less 10 %.
- Site projects start only when no site of the sector is closed and 80 % of the jobs are filled.
- An investor puts in up to 60 % of their own money and at least 40 % of the cost. A loan pays the rest. The chance to act is $0.2 + 0.6\,\text{ambition}$.

**Tax.** The rate is 0 by default. A tax takes that share of wages, profits and rents. The treasury first pays adults who cannot afford two weeks of basic needs, up to that amount. What is left above a quarter of that amount per adult goes to all adults in equal parts.

**Start.** Each adult gets 120 coins and each site 600. A random 15 % of the adults own the sites. The first wage is 2.5.

## 10. Plan

There is no money. Site output goes to the common store every week.

**Reports.** For each sector, the planner sees $\tilde y_r = \bar y_r (1 + \varepsilon)$, with $\varepsilon$ uniform in $\pm 10\,\%$.

**Production target.** Every 28 days, the planner solves the flow through the store by repeated substitution (8 rounds):

$$F_i = H_i + g\,[i = \text{goods}] + \sum_r a_{r,i} X_r, \qquad X_r = \max\left(0,\; F_r + \frac{30F_r - \text{store}_r}{60}\right)$$

- $H$ is the need of the households, $g$ is the goods target and $X$ is the output to plan. Food also gets the expected spoilage.
- A sector that cannot get an input gets no workers.

The staff per sector is $n_r = X_r/\tilde y_r$. The planner finds the largest $g$, up to 0.5 per need share per day, with $\sum_r n_r \le$ workforce. It uses bisection (30 steps).

**Building.** Inputs for projects and repairs are part of the flow above, spread over 60 days. At most 10 % of the workforce plus 2 people build. The plan starts:

- a new site when a sector needs more than 85 % of its capacity;
- a new home when there are fewer than 1.15 places per person.

**Housing list.** Every plan, homeless families come first, then crowded ones, each by waiting time. A family gets the home with the most room. If nothing fits, a homeless family moves in with others, up to twice the places. There is no rent.

**Assignment.** Scarce labor goes to water, food, building, energy, materials and goods, in this order. Workers who know the sector go first. People work until 65. A person with a motivation below 0.25 does not take part.

**Rations.** Each household gets water, food and energy up to 14 days of need. If the store holds less, everybody gets the same part of what they lack. One quarter of the goods in the store is handed out each week, by need share. Sites get inputs for 14 days after that. Projects and repairs get at most half of what is left.

**Barter.** People swap rations in random pairs each week. One more unit of resource $r$ is worth $v_r = \text{base price}_r/(2 + \text{days in stock})$ to a person; for goods this is multiplied by $0.5 + \text{ambition}$. Two people trade when the product of both gains is above 1.5. The rate is the geometric mean of what both would accept, and each gives at most a fifth of their stock.

## 11. Inheritance

- Household goods go to the family in both worlds.
- **Market:** money is split equally between the partner and the children, or the parents if there are none. Savings go the same way. Businesses and homes are handed out in turn, with their debts. Without family, the money is split between all adults, and the longest-serving worker takes the business.
- **Plan:** there is no money or business to inherit.
