# The scoring method {#sec-method}

The method checks whether a school's record is complete enough to compare, then adds up six parts into one score between 0 and 1, and sorts.
School need, taken from the school's own record, carries about 63% of the weight.
The other parts describe the district and the surroundings.
The research team chose the weights as policy assumptions, before interpreting which schools came out on top.
They are not estimated from data, and no outcome data exist that could show one set of weights to be right.

## The evidence gate {#sec-gate}

A school gets a score only if its record holds the details the score needs.
The tool never fills in a blank and never counts a blank as 0, so a thin record cannot look like low need.

A record passes the gate when all of these hold.

- The counts of permanent classrooms, all classrooms, teachers, teacher houses and six facility types are recorded, and none is negative.
- The total number of classrooms and the number of teachers are above 0, because both are divided by.
- The power source and the water source are recorded and match a known type.
- The remoteness category is one of the six known categories.
- The district context and the walking reach can be worked out.

In the current data 124 of the 212 records pass and 88 do not.
Of the 88, 52 have a blank detail, and the other 36 are complete but record 0 classrooms.
Two of the 52 also record 0 classrooms.
A recorded 0 may be a real situation or a placeholder, so the tool asks for a check and does not guess.
The last two conditions hold for every record today, so they hold no school back.

## The six parts of the score {#sec-components}

Each part runs from 0 to 1, and a higher value is a stronger reason to look at the school.

| Part | Weight | Share | What it describes |
|:----------------|:------:|:------:|:--------------------------------------------|
| School need, $N$ | 12/19 | 63.2% | Classrooms, teacher housing, facilities, power and water, remoteness |
| Area context, $A$ | 3/19 | 15.8% | Six education, activity and conflict figures for the district |
| Reach, $R$ | 1/19 | 5.3% | People living within 4 km of the school along the road network |
| Air quality, $Q$ | 1/19 | 5.3% | Modelled air-pollution index, 95th percentile of the days of 2025 |
| Emissions, $E$ | 1/19 | 5.3% | Greenhouse gases from fixed sources within 10 km |
| Land cover, $L$ | 1/19 | 5.3% | Share of water and flooded vegetation within 500 m |

Table: The parts of the primary score and their weights. {#tbl:weights}

### School need {#sec-need}

School need is the plain average of five shortfalls in the school's own record:

$$N = \frac{c + h + f + s + \ell}{5}.$$

| Shortfall | How it is worked out |
|:------------------------|:------------------------------------------------------|
| $c$, classrooms | 1 minus permanent classrooms divided by all classrooms |
| $h$, teacher housing | 1 minus teacher houses divided by teachers, and never below 0 |
| $f$, facilities | Share of six types the school lacks: library, workshop, practical-skills room, home-economics room, computer laboratory, special classroom |
| $s$, services | Average of a power value (generator 0.7, solar 0.4, hydro 0.3, grid 0.2) and a water value (river, stream, creek, lake or carried water 1.0; tank, well, rain or bore 0.5; piped or town supply 0.2) |
| $\ell$, remoteness | Highly accessible 0, accessible 0.2, moderately accessible 0.45, remote 0.7, very remote 0.9, extremely remote 1.0 |

Table: The five parts of school need. {#tbl:need}

The values for power, water and remoteness are the research team's scale.
When a record names two sources, the first match in the order above counts, so "solar and generator" counts as a generator.
Remoteness is one of the five parts, so $N$ is not purely a measure of buildings.

### Area context {#sec-area}

Area context describes the district, and every school in a district has the same value.
It is a weighted sum of six figures:

$$A = 0.25\,d_1 + 0.15\,d_2 + 0.25\,d_3 + 0.15\,d_4 + 0.10\,d_5 + 0.10\,d_6.$$

Here $d_1$ is 1 minus the share of students who move on from Grade 7 to Grade 10, and $d_2$ is the same for Grade 7 to Grade 12.
The next three are scaled district figures: $d_3$ rises as the number of secondary students per 1,000 people falls, $d_4$ rises as night-time light falls, and $d_5$ rises with the number of people living near recorded conflict.
The last, $d_6$, is how far girls fall short of half of enrolment, divided by one half, and is 0 when they are half or more.

### Putting different units on one scale {#sec-scaling}

People, light and air pollution come in different units, so the method places each value between a low mark and a high mark.
The low mark, $a_5$, is the 5th percentile of all 212 records, and the high mark, $a_{95}$, is the 95th.
A value at or below the low mark becomes 0, and one at or above the high mark becomes 1:

$$z(x) = \min\left(1, \max\left(0, \frac{x-a_{5}}{a_{95}-a_{5}}\right)\right).$$

For $d_3$ and $d_4$, where a low figure is the concern, the method uses $1 - z(x)$.
Reach, emissions, night-time light and conflict exposure are first replaced by $\ln(1 + x)$, so that a few very large values do not set the scale.
Land cover is already a share and is used as it is.
The marks always come from all the records, including the 88 without a rank, so filtering the list never changes a score.

If the two marks are equal, the scale has no width, and every school with a value gets 0.5.
The input then separates no schools.
Emissions are close to this: only 12 of the 212 records are above 0, and with 10 both marks would be 0.

## The primary score {#sec-score}

The score is the weighted sum of the six parts:

$$S_0 = \frac{0.60N + 0.15A + 0.05(R + Q + E + L)}{0.95} = \frac{12N + 3A + R + Q + E + L}{19}.$$

The division by 0.95 is there because an earlier version gave 5% to a supplied urgency value, $U$.
The primary score leaves it out, for two reasons, and keeps the other weights in proportion.
Nobody has been able to trace how that value was made.
The documented flood data that could replace it is low confidence.

A comment in early project code links $U$ to flooding, so the team looked at the [Aqueduct Floods](https://www.wri.org/research/aqueduct-floods-methodology) hazard maps of the World Resources Institute.
They come from a global model with pixels of about 1 km.
The river maps describe the climate of 1960 to 1999 and have no value at 15 of the 124 ranked schools, and neither the river nor the coastal maps include flood protection.
The team has not checked the maps against floods observed in Papua New Guinea.
So flooding enters no score, and $U$ stays a sensitivity check until better flood data exists.

The weights tell a reader what can move a school.
An increase of 0.10 in school need adds 0.063 to the score.
That is more than air quality, emissions, land cover or reach can add across its whole range, which is 0.053.
Going from the best to the worst possible area context adds 0.158.

The tool sorts by the unrounded score, highest first.
If two schools have exactly the same score, the school name decides.

## A worked example {#sec-example}

School W is invented.
We ran it through the tool's own scoring code with the scale marks of the 2025 data, and every number below comes from that run.

**Step 1, the gate.**
School W records 8 classrooms, 15 teachers, all six facility counts, a power source, a water source and a remoteness category.
It passes.

**Step 2, school need.**
Each of the five shortfalls comes from the school's own record.

| Record | Calculation | Shortfall |
|:---------------------------------------|:-----------------------------|----------:|
| 3 of 8 classrooms are permanent | $1 - 3/8$ | 0.6250 |
| 6 houses for 15 teachers | $1 - 6/15$ | 0.6000 |
| A library and a home-economics room, 2 of 6 types | $1 - 2/6$ | 0.6667 |
| Solar power, tank water | $(0.4 + 0.5)/2$ | 0.4500 |
| Remote | from the scale | 0.7000 |

Table: School need for School W. {#tbl:example-need}

$$N = \frac{0.6250 + 0.6000 + 0.6667 + 0.4500 + 0.7000}{5} = 0.6083.$$

**Step 3, area context.**
The six figures describe School W's district.

| District figure | Calculation | Value | Weight |
|:--------------------------------|:---------------------------------------|------:|------:|
| 62% move on to Grade 10 | $1 - 0.62$ | 0.3800 | 0.25 |
| 18% move on to Grade 12 | $1 - 0.18$ | 0.8200 | 0.15 |
| 110 secondary students per 1,000 people | $1 - (110 - 39.65)/(248 - 39.65)$ | 0.6623 | 0.25 |
| Night-time light of 800 | $1 - (\ln 801 - 4.9962)/(7.9578 - 4.9962)$ | 0.4295 | 0.15 |
| No one near recorded conflict | scaled 0 | 0.0000 | 0.10 |
| Girls are 45% of enrolment | $(0.50 - 0.45)/0.50$ | 0.1000 | 0.10 |

Table: Area context for School W. Night-time light is in nW cm^-2^ sr^-1^ km^2^. {#tbl:example-area}

Multiplying each value by its weight and adding gives $A = 0.4580$.

**Step 4, the four smaller parts.**
Reach and air quality are scaled between their low and high marks.

$$
\begin{aligned}
R &= \frac{\ln 6001 - 6.0026}{10.4171 - 6.0026} = 0.6110 && \text{(6,000 people within walking distance)} \\
Q &= \frac{50 - 31.44}{64.81 - 31.44} = 0.5562 && \text{(air-quality index of 50)} \\
E &= 0 && \text{(no fixed source within 10 km)} \\
L &= 0.0800 && \text{(8\% water or flooded vegetation)}
\end{aligned}
$$

**Step 5, the score.**
Each part adds its value times its weight.

| Part | Value | Weight | Adds to the score |
|:----------------|-------:|-------:|-------:|
| School need, $N$ | 0.6083 | 12/19 | 0.3842 |
| Area context, $A$ | 0.4580 | 3/19 | 0.0723 |
| Reach, $R$ | 0.6110 | 1/19 | 0.0322 |
| Air quality, $Q$ | 0.5562 | 1/19 | 0.0293 |
| Emissions, $E$ | 0.0000 | 1/19 | 0.0000 |
| Land cover, $L$ | 0.0800 | 1/19 | 0.0042 |
| Score, $S_0$ |  |  | 0.5222 |

Table: The primary score of School W. {#tbl:example-score}

School need supplies 0.3842 of the 0.5222, close to three quarters.
The app shows this breakdown for every ranked school, so a reader can see what put it there.

## When a figure is missing {#sec-missing}

If a school passes the gate but has no air-quality, emissions or land-cover figure, the tool does not guess.
It works out the lowest and highest score the school could have, and shows the best and worst rank that follow.

A missing part could be anything from 0 to 1, so it adds between nothing and its full weight.
Let $x_{ik}$ be the value of part $k$ for school $i$, $w_k$ its weight and $M_i$ the set of missing parts:

$$S_i^{\mathrm{lo}} = \sum_{k \notin M_i} w_k x_{ik}, \qquad S_i^{\mathrm{hi}} = S_i^{\mathrm{lo}} + \sum_{k \in M_i} w_k.$$

The best rank counts the schools that are ahead whatever the missing figures turn out to be, and the worst rank counts the schools that could be ahead:

$$r_i^{\mathrm{best}} = 1 + \#\{\,j \neq i : S_j^{\mathrm{lo}} > S_i^{\mathrm{hi}}\,\}, \qquad r_i^{\mathrm{worst}} = 1 + \#\{\,j \neq i : S_j^{\mathrm{hi}} > S_i^{\mathrm{lo}}\,\}.$$

Exact ties go by school name in both.

Suppose an invented School Z is like School W but has one more teacher house and no air-quality figure.
Its score lies between 0.4845 and 0.5371, a width of 1/19.
School W's 0.5222 falls inside that interval.
Against School W and an invented School X that scores 0.5611, School Z can rank 2nd or 3rd, and the app would show that range.

With the 2025 inputs every one of the 124 schools has every figure and a single rank.
The rule stays because a later data update may leave a gap.

## Other ways to order the same schools {#sec-rules}

Adding up parts lets a high value in one make up for a low value in another.
Some decision-makers will not want that, so the tool offers rules that treat the trade differently.

**Need-first** sorts by $N$ alone.
The other parts only separate schools whose need is exactly equal.

**Bottleneck** gives extra weight to the larger of school need and area context:

$$T_0 = 0.60\,S_0 + 0.40\,\max(N, A).$$

Three invented schools show the difference.
School X has slightly less need than W but a worse-off district, and School Y has low need in the worst-off district.

| School | $N$ | $A$ | $S_0$ | $T_0$ | Rank by $S_0$ | Rank by need-first | Rank by $T_0$ |
|:---------|------:|------:|------:|------:|------:|------:|------:|
| W | 0.6083 | 0.4580 | 0.5222 | 0.5566 | 2 | 1 | 3 |
| X | 0.5700 | 0.6471 | 0.5611 | 0.5955 | 1 | 2 | 1 |
| Y | 0.2800 | 0.8659 | 0.3792 | 0.5739 | 3 | 3 | 2 |

Table: Three invented schools under three rules. {#tbl:example-rules}

On the real list the rules agree on most of the top 20, but some schools move a long way.

| Rules compared | Shared top 20 | Rank correlation | Median move | Largest move |
|:-------------------------------|------:|------:|------:|------:|
| Primary and need-first | 17 | 0.921 | 7 | 45 |
| Primary and bottleneck | 18 | 0.940 | 6 | 43 |
| Need-first and bottleneck | 17 | 0.870 | 11 | 57 |

Table: Agreement between rules on the 124 ranked schools. Moves are in places. {#tbl:agreement}

Choosing between these rules is a policy decision, and the data cannot say which is more accurate.

The app has four more rules for comparison.
Three put the urgency value $U$ back into the rules above, and the app labels them as sensitivity checks.
The fourth is a conventional benchmark, $0.55N + 0.20A + 0.15U + 0.10R$.

## Testing the weights {#sec-draws}

Someone else could reasonably choose different weights, so the study asked which schools stay near the top when the weights change.
It drew new weights at random 5,000 times, ranked the schools each time, and counted how often each one landed in the top 20.
It did this in three settings: broad, in which the weights change a lot, central, and tight, in which they change a little.

Each run draws one set of weights for the six parts and another for the five parts of school need:

$$w \sim \text{Dirichlet}\left(\tfrac{\kappa}{19}(12, 3, 1, 1, 1, 1)\right), \qquad v \sim \text{Dirichlet}\left(\tfrac{\lambda}{5}(1, 1, 1, 1, 1)\right).$$

A Dirichlet draw is a set of random shares that add to 1.
On average the shares equal the declared weights, and larger values of the concentrations $\kappa$ and $\lambda$ keep them closer.
Each run also picks walking, cycling or driving reach with equal chance, and one run in four, on average, leaves Grade 10 progression out of area context and raises the weights of most of the other district figures.

| Setting | $(\kappa, \lambda)$ | Weight of school need in 90% of runs | Top 20 in at least 80% of runs |
|:-----------------------|:---------:|:----------------:|:----------------:|
| Broad | (20, 15) | 0.454 to 0.798 | 10 |
| Central | (40, 35) | 0.504 to 0.753 | 14 |
| Tight | (100, 80) | 0.552 to 0.710 | 17 |

Table: The three test settings. The last column counts schools. {#tbl:settings}

### What "often in the top 20" means {#sec-often}

The app marks a school "Often in the top 20 when shares change" if it reached the top 20 in at least 80% of runs in all three settings.
Ten schools have the mark.
For them, a place in the top 20 does not hang on one exact set of weights.

Three cautions apply.

- The percentage is a share of runs under settings the team declared.
  It is not the probability that a school needs help or that an inspection will confirm need.
- The 80% line is a convention, and 5,000 runs leave an uncertainty of about 1.1 percentage points either side of it (two standard errors).
  One school sits just above the line and one just below, so the count could be 9, 10 or 11 with other random draws.
- The test changes the weights and leaves the records as they are.
  It cannot detect a wrong classroom count.
  The count also depends on the conflict data, as the chapter on [limits](#sec-weak-inputs) explains.

## How to read a rank {#sec-read-rank}

Read a rank as "look here earlier", and then read the reasons.

- **Ranks count among the 124 schools that have one.**
  The other 88 are not below them.
  They are not in the comparison.
- **Small gaps in rank mean little.**
  Ranks 20 and 21 differ by 0.0044 in score, and ranks 11 to 30 span only 0.067.
  One corrected classroom count can move a school several places.
- **Look at what adds most.**
  A place that rests on school need deserves more weight than one that rests on air quality or emissions.
- **Compare the rules.**
  A school near the top under all three rules owes its place less to the choice of rule than one that only a single rule puts there.
- **A low rank does not clear a school.**
  It means the recorded figures give less reason to go there first.
