/** Definitions that several sentences share, kept in one position so they cannot drift apart. */

export const GROUPS_MEANING =
  "Being put in order is not a selection or an approval; it only means the record has enough detail to compare.";
export const SEPARATE_MEASURES =
  "Air quality, nearby emissions and land cover are three separate measures, and the screen never adds them together.";
export const SCHOOL_NEED_DEFINITION =
  "School need is a 0 to 1 measure built from five parts of the school's own record: permanent classrooms, teacher housing, facility types, power and water, and remoteness.";
export const AIR_DEFINITION =
  "The air-quality figure is an air-pollution index assigned to the school's location.";
export const SIX_FACILITIES =
  "library, workshop, practical-skills room, home-economics room, computer laboratory and special classroom";
// Wording kept in one position: no source in the project confirms this is an official national scale.
export const REMOTENESS_SCALE = "a six-step remoteness scale from highly accessible to extremely remote";
export const SOURCE_LINE =
  'Source: the revised research paper "Comparing school inspection screening approaches under incomplete evidence in Papua New Guinea", which makes the rule without urgency its main rule.';
/**
 * Where the default data's figures come from, for the public method page, which is built without the API and so
 * cannot read a version's own sources as the tool does. Each source is the short name the API gives it for the
 * location data's release that the default version takes six inputs from (the API's table of source short names in
 * services/api/app/models/screening.py), and the earlier paper's date is that of data version paper-2026-10-12.
 * When the default data changes, these sentences change with it (tests/provenance.test.ts checks the names).
 */
export const DATA_SOURCES: readonly string[] = [
  "The tool's default data, which the current version of the paper uses, takes six inputs from 2025 sources: how many people live within walking reach, from WorldPop R2025A and OpenStreetMap roads; air quality, from CAMS forecasts; nearby emissions, from Climate TRACE v5.10.0; land cover, from Dynamic World 2025; night-time light, from VIIRS monthly night lights; and conflict exposure, from UCDP GED 26.1 and WorldPop R2025A.",
  "Everything else comes from the study's own files, such as the school records, the urgency rating, and the district figures on moving on from Grade 7 and on secondary enrolment.",
  "The earlier version of the paper, of 12 October 2026, took every input from the study's own files. Its data stays in the tool as a second choice, for anyone checking that version.",
];

/** The six categories the research team's remoteness scale holds, as the engine reads them (lower case). */
export const REMOTENESS_CATEGORIES: readonly string[] = [
  "highly accessible",
  "accessible",
  "moderately accessible",
  "remote",
  "very remote",
  "extremely remote",
];
