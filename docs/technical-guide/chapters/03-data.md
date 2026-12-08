# Data and sources {#sec-data}

The score reads two kinds of data.
The study's own files hold the school records and the district education figures.
Public 2025 sources supply six location inputs: people within walking reach, air quality, nearby emissions, land cover, district night lights and district conflict exposure.
This chapter names the sources, explains how the location inputs are measured, and says how far each can be trusted.
The [method chapter](#sec-method) says how each figure enters the score.

## The study's own files

The school records reached the study as one assembled file with 212 rows, spread over 22 provinces and 79 districts.
The file does not name its owner, the system or survey it came from, the date it was extracted or the period it describes.
It carries no official school identifier, so records are matched by school name.
We do not know whether the 212 schools are a complete list or a sample, and they should not be read as nationally representative.
The file is not in the public repository.

The classroom, teacher, house and facility counts, the power and water sources, the remoteness category and the supplied urgency value are recorded for each school.
The unit of the urgency value is not known.
The education figures are recorded for each district: the percentages of students who move on from Grade 7 to Grades 10 and 12, secondary students per 1,000 people, and female and total enrolment in Grades 7 to 12.
A district figure is the same for every school in the district, so it cannot separate neighbours.

The study made two corrections before scoring.
It replaced the district name on 5 records whose coordinates fall in a different district.
It also capped the Grade 10 progression rate at 100 percent for 15 records in 4 districts, where the file gave a higher figure.

The exact field names and units are in the scoring package, in `screening/inputs.py`.

## The six location inputs {#data-inputs}

[](#tbl:data-location-inputs) gives the source and version of each input.

| Input | Unit | Level | Source and version |
|:-----------------|:--------------|:---------|:-------------------------------|
| People within walking reach | People | School | WorldPop R2025A v1, 2025 population; OpenStreetMap roads, extract of 15 November 2026 |
| Air quality | US AQI | School | CAMS global forecasts, all days of 2025 |
| Nearby emissions | Tonnes CO~2~e | School | Climate TRACE v5.10.0, year 2025 |
| Water and flooded vegetation | Share, 0 to 1 | School | Google Dynamic World V1, year 2025 |
| Night lights | nW cm^-2^ sr^-1^ km^2^ | District | VIIRS monthly composites, version 1, 2025 |
| Conflict exposure | People | District | UCDP GED 26.1, 2025 events; WorldPop R2025A v1 |

Table: The six 2025 location inputs. District values use the geoBoundaries second-level boundaries for Papua New Guinea. {#tbl:data-location-inputs}

## How the location inputs are measured

A versioned school-level extract supplies all six inputs, computed from the coordinates in the school records.

**People within walking reach.**
A routing program follows mapped roads and paths outwards from the school for 4 km and draws the area it can reach.
We then add up the estimated residents inside that area, from a population map with 100 m squares.
The limit is a distance along the network, not a walking time.

**Air quality.**
The Copernicus Atmosphere Monitoring Service (CAMS) forecasts pollution worldwide on a grid with cells about 44 km across.
For each day $t$, the concentration $C_{kt}$ of each of six pollutants $k$ in the school's cell is converted to a US Air Quality Index value $I_k$, using the breakpoints published in May 2024.
The pollutants are fine and coarse particles, ozone, carbon monoxide, nitrogen dioxide and sulphur dioxide.
The day's index is the worst of the six, and the input is the 95th percentile over the year:

$$
q_i = P_{95}\left(D_{i,1},\ldots,D_{i,365}\right), \qquad D_{it} = \max_{k} I_k\left(C_{kt}\right).
$$

On about 18 days in the year the index is at or above this value.

**Nearby emissions.**
Climate TRACE lists facilities with their location and yearly greenhouse gas emissions.
We add the 2025 emissions $m_j$ of every fixed facility $j$ whose distance $\delta_{ij}$ from school $i$ is at most 10 km:

$$
e_i = \sum_{j:\, \delta_{ij} \le 10\,\mathrm{km}} m_j .
$$

Distance inside the circle makes no difference.
Transport routes and area totals are left out, and facilities across a border count.

**Water and flooded vegetation.**
Dynamic World labels each 10 m square of a satellite image with one of nine land-cover types.
We take each square's most common label in 2025 and compute, within 500 m of the school,

$$
L_i = \frac{\text{area labelled water or flooded vegetation}}{\text{area with any label}} .
$$

A square that no 2025 image captured has no label and counts in neither area.

**Night lights.**
A satellite records how bright each ground square, or pixel, is at night.
For each pixel $p$ we average its monthly brightness over 2025, giving $\bar{r}_p$, multiply by the pixel's area $a_{pd}$ inside district $d$, and add up:

$$
g_d = \sum_{p \in d} \bar{r}_p \, a_{pd} .
$$

A pixel counts only if it has cloud-free data in at least six months, with at least two in each half of the year.
If February lacks data, it is filled with the median of up to four of the nearest months that have it.
The result grows with both the lit area and its brightness.
It does not measure electricity access or income.

**Conflict exposure.**
The Uppsala Conflict Data Program (UCDP) records the place and date of conflict events.
The district is divided into small cells about 1 km across, and we add the residents $n_h$ of every cell $h$ whose centre is within 50 km of at least one 2025 event $j$:

$$
x_d = \sum_{h \in d} n_h \, \mathbf{1}\left[\min_j \delta_{hj} \le 50\,\mathrm{km}\right].
$$

The bracket is 1 when the condition holds and 0 otherwise, so each person counts once however many events are near.
Only events located to a district or more precisely are used, and events across a border count.

## Status and reliability labels

Every location value has a status.
**Measured** means that the source gave a value, which can be zero.
**None found** means that the source was searched and nothing was there, such as no facility within 10 km.
**Missing** means that no value could be computed.
[](#tbl:data-status) counts them.

| Input | Measured | None found | Missing | Reliability of measured values |
|:-----------------------------|---------:|-----------:|--------:|:-----------------------------|
| People within walking reach | 212 | 0 | 0 | 203 medium, 9 low |
| Air quality | 212 | 0 | 0 | 212 low |
| Nearby emissions, 10 km | 12 | 200 | 0 | 12 low |
| Water and flooded vegetation | 71 | 140 | 1 | 71 medium |
| Night lights | 212 | 0 | 0 | 203 high, 9 low |
| Conflict exposure | 38 | 174 | 0 | 38 low |

Table: Status and reliability of the six location inputs across the 212 records. None-found and missing values carry no reliability label. {#tbl:data-status}

The score uses the status but not the reliability label.

- A measured value enters as it is, whether its label is high, medium or low.
- A none-found value enters as 0. It does not show that the place is clean, dry or safe.
- A missing value is never filled in. If $Q$, $E$ or $L$ is missing, the school gets a lowest and a highest possible score instead of one score. If $R$ or any part of $A$ is missing, the school joins the records to verify.

The one missing value, a land-cover share, belongs to a school already among the records to verify.
All 124 ranked schools therefore have a single score.

The labels follow fixed rules.
Walking reach is medium by default, and low when the school's point is more than 500 m from where it joins the road network.
Night lights are high, and low when usable pixels cover less than half of the district.
Land cover is medium because the labels come from an automatic classifier.
Air quality is low because it is a forecast.
Emissions are low because the facility list is incomplete (9 schools), or because a mine, landfill or reservoir is stored as a single point (3 schools).
Conflict exposure is low because UCDP records 50 or fewer events in the country for the year.

## Known weak spots

The [limits chapter](#sec-weak-inputs) says what the weakest inputs do to the list.
These points help when one school's figure looks odd.

- **Walking reach** depends on which roads and paths volunteers have mapped. A school more than 500 m from the mapped network joins it at the nearest well-connected road, so its walking area starts there. One school has a count of 0 for this reason.
- **Air quality** works mainly as a regional adjustment: among ranked schools, 78 percent of the variation in $Q$ lies between provinces. The highest values come from forecast volcanic sulphur dioxide.
- **Emissions** count greenhouse gases, not the pollution that pupils breathe. Only 3 ranked schools have a value above zero.
- **Land cover** is only partly labelled around some schools, in one case for about 21 percent of the circle.
- **Night lights** can make a cloudy district look darker than it is, because areas without enough cloud-free months add nothing.
- **Conflict exposure** rests on few events. Only one district with a school in the data recorded an event in 2025.

The study first used an earlier set of the same six inputs.
Walking reach, emissions, night lights and land cover put schools in almost the same order in both sets, but air quality and conflict exposure are in effect new measures, with rank correlations of $-0.05$ and 0.01.

## Licences and credits

Anyone who republishes the location inputs, or figures made from them, should carry the credits in [](#tbl:data-licences).
The app's province maps carry one more: "Boundaries: World Bank Official Boundaries, CC BY 4.0."

| Source | Licence | Credit |
|:---------------------|:--------------|:-------------------------------------------------------|
| WorldPop R2025A | CC BY 4.0 | WorldPop, Global2 population counts, release R2025A v1. |
| OpenStreetMap, through Geofabrik | ODbL 1.0 | © OpenStreetMap contributors, available under the Open Database License. |
| CAMS global forecasts | CC BY 4.0 | Contains modified Copernicus Atmosphere Monitoring Service information 2025. Neither the European Commission nor ECMWF is responsible for any use that may be made of the Copernicus information or data it contains. |
| Climate TRACE v5.10.0 | CC BY 4.0 | Climate TRACE, emissions inventory v5.10.0, with changes noted. |
| Dynamic World V1 | CC BY 4.0 | Produced for the Dynamic World Project by Google in partnership with National Geographic Society and the World Resources Institute. |
| VIIRS night lights | CC BY 4.0 | Made utilizing VIIRS DNB monthly VCMSLCFG data produced by the Earth Observation Group, Payne Institute for Public Policy, Colorado School of Mines. |
| UCDP GED 26.1 | CC BY 4.0 | Uppsala Conflict Data Program; Sundberg and Melander (2013). |
| geoBoundaries | CC BY 3.0 IGO | geoBoundaries, Runfola et al. (2020); Papua New Guinea National Statistics Office and OCHA ROAP. |

Table: Licences and credits of the public sources, as read in November 2026. {#tbl:data-licences}

Three points need care before the data are used elsewhere.
OpenStreetMap's licence has a share-alike condition: a database derived from it that is made public must be offered under the same licence.
The night-light and land-cover data were read through Google Earth Engine under its noncommercial terms, so a commercial use needs its own access.
None of the licences above covers the school records. The app shows them to anyone, but ask the project team before republishing them.
