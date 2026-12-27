# The maths

This page gives every rule that drives the simulation, with the default values. The code is in `engine/src/`. All physical and human constants are the same in both worlds. Only the sections "Market" and "Plan" differ.

Notation: $[x]_a^b$ limits $x$ to the range $a$ to $b$. $x \mathrel{+}= y$ means that $y$ is added to $x$. A year has 360 days.

## 1. Units and accounting

- Quantities are integers in 1/1,000 of a unit. Money is an integer in 1/1,000,000 of a coin.
- The cost of quantity $q$ at price $p$ per unit is $\lfloor p\,q \rfloor$ in the smallest money unit.

For each resource $r$, on every day:

$$\text{initial}_r + \text{produced}_r - \text{input}_r - \text{consumed}_r - \text{spoiled}_r = \sum_{\text{accounts}} \text{stock}_r$$

$$\sum_{\text{accounts}} \text{money} = \text{constant}, \qquad \text{every stock and balance} \ge 0$$

`World::audit()` checks these equations exactly, without a tolerance. Gathered food and water count as produced.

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

The number of sites is fixed at the start. Each mine holds 1,000,000 units of ore.

Labor at site $s$ is the sum over the workers who are not ill:

$$L_s = \sum_{c} e_c \, k_c \, d_{c,s}$$

| Term | Formula |
|---|---|
| Effort | $e = (0.5 + 0.5\,\text{health})(0.4 + 0.6\,\text{motivation})$ |
| Skill | $k = (0.7 + 0.6\,\text{education})(1 + 0.2\min(1, \text{days in this sector}/1080))$ |
| Commute | $d = \max(0.6,\; 1 - 0.008\,\text{distance in cells})$ |

Output uses fixed proportions (Leontief), where $Q_s$ is the land or ore quality:

$$Y_s = \min\left(L_s A_r Q_s,\; \min_i \frac{\text{stock}_i}{a_{r,i}},\; \text{ore left}\right)$$

$Q_s$ is 0.8 to 1.2 for farms and 0.9 to 1.1 for other sites.

The manager estimates output per worker, before input limits, with a moving average: $\hat y \mathrel{+}= 0.05\,(\text{output per present worker} - \hat y)$.

## 4. Needs and the body

An adult needs 1 food, 1 water and 0.3 energy per day. A child under 14 needs 0.6 of that. $\sigma$ is this need share (1 or 0.6).

If a pantry cannot cover the whole household, everybody in it gets the same part of their need. $m_r$ is the part of the need that a person got.

**Goods.** A household uses 1/20 of its goods stock per day. With $g$ goods per need share:

$$\text{comfort} \mathrel{+}= \frac{1}{60}\left(0.7\,\frac{g}{g+0.2} + 0.3\,m_{\text{energy}} - \text{comfort}\right)$$

**Daily change of the body:**

$$\text{nutrition} \mathrel{+}= \frac{m_{\text{food}} - \text{nutrition}}{20}, \qquad \text{hydration} \mathrel{+}= \frac{m_{\text{water}} - \text{hydration}}{4}$$

With $f = \min(\text{nutrition}, \text{hydration})$ and age in years:

$$\text{health} \mathrel{+}= \frac{1}{40}\left((0.2 + 0.8f)\,\Big[1 - \tfrac{\text{age}-50}{100}\Big]_{0.5}^{1} \cdot i \;-\; \text{health}\right)$$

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

$$\text{stress} \mathrel{+}= 0.2\big(\min(1,\; 0.6(1-f) + 0.3\,[\text{jobless}] + 0.2\,[\text{ill}]) - \text{stress}\big)$$

$$\text{happiness} = 0.30f + 0.20\,\text{health} + 0.20\,\text{comfort} + 0.15\,\text{belonging} + 0.15(1 - \text{stress})$$

$$\text{belonging} = \min(1,\; 0.5\,[\text{partner or guardian}] + 0.125 \cdot \text{living friends})$$

**Education**, once a week from age 6 to 15:

$$\text{education} \mathrel{+}= 0.004\left(\Big(0.5\,\text{guardian's education} + 0.5\,\tfrac{\text{ambition} + \text{patience}}{2} + 0.05\Big) f - \text{education}\right)$$

## 7. Family and friends

Once a month, for each adult of 18 or older:

- **Friends.** The chance to approach somebody is $0.15 \cdot \text{sociability}$. The other person accepts with a chance equal to the mean trust of both. The limit is 8 friends.
- **Couples.** A single person under 50 looks with a chance of 0.06. They compare 12 random people. A match needs a closeness above 0.75, where closeness is 1 minus the mean difference in ambition, altruism, sociability and patience. The age difference is at most 12 years, and close family is excluded.
- **Children.** A woman under 43 with a partner becomes pregnant with a chance of 0.045 if the couple has fewer living children than the mean of their wishes, if $f > 0.9$, and if the pantry holds more than 4 days of food and water. A birth follows after 270 days.

Each trait of a child is half the mean of the parents and half a new random trait.

**Gifts.** Each week, a person with less than 3 days of food or water asks family first, then friends. A donor keeps 5 days for their own household. The donor agrees with a chance of altruism, plus 0.4 for family.

## 8. Market

This section runs once a week. $C_r = \sum_i a_{r,i}\,P_i$ is the input cost at mean market prices $P_i$. The margin of a business with price $p$ and wage $w$ is:

$$\mu = p - C_r - \frac{w}{\hat y}$$

**Demand.** $\hat D \mathrel{+}= 0.25\,(D - \hat D)$, where $D$ is (sold + unmet) per day. $u$ is the unmet share of that demand. Stock cover is $T = \text{stock}/\hat D$, and the target $T^*$ is 20 days.

**Price.**

$$\delta = 0.03\left[\frac{T^* - T}{T^*}\right]_{-3}^{1}, \qquad p \mathrel{\times}= \begin{cases} 1 + \max(\delta, 0) + 0.27\,u & u > 0 \\ 1 & \delta < 0,\ \mu \le 0,\ T < 3T^* \\ 1 + \delta & \text{otherwise} \end{cases}$$

The factor 0.27 is price step × (urgency − 1) = 0.03 × 9. A price cannot exceed all the money in the world. If no business in a sector is open, its reference price rises by 2 % per week.

**Wage**, with $v$ = empty jobs / wanted jobs:

$$\frac{\Delta w}{w} = \begin{cases} 0.02\,\big(1 + 9\,v \min(1, \mu/p)\big) & \text{empty jobs and } \mu > 0 \\ -0.01 & \mu < 0 \\ -0.005 & \text{no empty jobs and unemployment} > 8\,\% \\ 0 & \text{otherwise} \end{cases}$$

**Staff.** The wanted output rises with the margin, which is how competition pushes prices toward cost:

$$O = \max\left(0,\; \hat D\,\Big(1 + [\mu/p]_0^1\Big) + \frac{T^*\hat D - \text{stock}}{30}\right), \qquad n = \left\lceil \min(O/\hat y,\ \text{capacity}) \right\rceil$$

$n$ is also limited to the staff that two weeks of cash can pay. A business with a loss and more than 10 days of stock cuts one worker.

**Owner.** The buffer $B$ is 30 days of wages and inputs. The owner takes half of the cash above $B$. If cash falls below $B/3$ and $\mu > 0$, the owner puts in up to a third of their own money. A business without workers for 8 weeks closes.

**Workers.** $b$ is the price of one day of basic needs and $S$ is savings in days of $b$.

- The lowest accepted wage is $1.2\,b\min(1, S/90)$.
- An offer is worth $w \cdot d \cdot 1.1^{[\text{same sector}]}$, with the commute term $d$ from section 3.
- A person with a job looks around with a weekly chance of $0.05 + 0.15\,\text{ambition}$ and moves for more than 1.1 times the current wage.
- People stop work with savings of more than 10 years, or 1 year from age 65. Everybody stops at 75.

**Shopping.** Partners first share their money equally. Buyers come in random order and buy from the cheapest seller upward: water, food, then energy, up to 14 days of need. The weekly budget for goods is money × $7/(60 + 240\,\text{patience})$. Businesses buy inputs for 14 days.

**New businesses.** Every fourth week, each closed site with a positive expected margin can find a founder. The capital is 60 days of wages for one worker and 60 days of inputs for two. A founder needs 1.5 times that capital and acts with a chance of $\text{risk} \cdot \text{ambition}$.

**Start.** Each adult gets 120 coins and each site 600. A random 15 % of the adults own the sites. The first wage is 2.5.

## 9. Plan

There is no money. Site output goes to the common store every week.

**Reports.** For each sector, the planner sees $\tilde y_r = \bar y_r (1 + \varepsilon)$, with $\varepsilon$ uniform in $\pm 10\,\%$.

**Production target.** Every 28 days, the planner solves the flow through the store by repeated substitution (8 rounds):

$$F_i = H_i + g\,[i = \text{goods}] + \sum_r a_{r,i} X_r, \qquad X_r = \max\left(0,\; F_r + \frac{30F_r - \text{store}_r}{60}\right)$$

- $H$ is the need of the households, $g$ is the goods target and $X$ is the output to plan. Food also gets the expected spoilage.
- A sector that cannot get an input gets no workers.

The staff per sector is $n_r = X_r/\tilde y_r$. The planner finds the largest $g$, up to 0.5 per need share per day, with $\sum_r n_r \le$ workforce. It uses bisection (30 steps).

**Assignment.** Scarce labor goes to water, food, energy, materials and goods, in this order. Workers who know the sector go first. People work until 65. A person with a motivation below 0.25 does not take part.

**Rations.** Each household gets water, food and energy up to 14 days of need. If the store holds less, everybody gets the same part of what they lack. One quarter of the goods in the store is handed out each week, by need share. Sites get inputs for 14 days after that.

## 10. Inheritance

- Household goods go to the family in both worlds.
- **Market:** money is split equally between the partner and the children, or the parents if there are none. Businesses are handed out in turn. Without family, the money is split between all adults, and the longest-serving worker takes the business.
- **Plan:** there is no money or business to inherit.
