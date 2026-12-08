/**
 * School need worked out in the browser, for a record a reader completes or adds on the map screen.
 *
 * The scoring engine is the reference (`packages/school_scoring/school_scoring/screening/components.py`): the same
 * scales, the same clipped shares and the same order of sums, so from the same numbers it gives the same figures.
 *
 * The numbers it starts from can be shorter. The live API sends a stored score or part with at most 15 significant digits,
 * and the engine ranks on all of them. So a score worked out here can differ from a real run's in its last digit, and
 * two scores closer than that are ordered by the digits the API sent, and by school name when those are equal.
 * tests/your-schools/parity.test.ts holds these sums to figures the engine itself wrote.
 */
import type { InputsResponse } from "@/lib/screening/types";

export const FACILITY_FIELDS = [
  "libraries",
  "workshops",
  "practical_skills_buildings",
  "home_economics_buildings",
  "computer_labs",
  "specialized_classrooms",
] as const;
export const COUNT_FIELDS = [
  "total_classrooms",
  "permanent_classrooms",
  "teachers",
  "teacher_houses",
  ...FACILITY_FIELDS,
] as const;
export const CHOICE_FIELDS = ["power_source", "water_source", "locality"] as const;
/** The 13 details school need is worked out from, in the order the form asks for them. */
export const DETAIL_FIELDS = [...COUNT_FIELDS, ...CHOICE_FIELDS] as const;

export type CountField = (typeof COUNT_FIELDS)[number];
export type ChoiceField = (typeof CHOICE_FIELDS)[number];
export type DetailField = (typeof DETAIL_FIELDS)[number];

/** The counts the method divides by, so a 0 cannot be used. */
export const ABOVE_ZERO: ReadonlySet<CountField> = new Set(["total_classrooms", "teachers"]);

/**
 * The engine's three scales. A power or water text takes the first step one of whose words it holds, so the order
 * matters: a school with a generator and solar panels counts as a generator.
 */
const POWER = [
  { key: "generator", words: ["generator"], deficit: 0.7 },
  { key: "solar", words: ["solar"], deficit: 0.4 },
  { key: "hydro", words: ["hydro"], deficit: 0.3 },
  { key: "grid", words: ["png power", "grid", "mains"], deficit: 0.2 },
] as const;
const WATER = [
  { key: "surface", words: ["river", "stream", "creek", "lake", "bringing", "brining"], deficit: 1 },
  { key: "tank", words: ["tank", "well", "rain", "bore"], deficit: 0.5 },
  { key: "piped", words: ["piped", "town supply", "tap", "reticulated"], deficit: 0.2 },
] as const;
const LOCALITY = [
  { key: "highly accessible", deficit: 0 },
  { key: "accessible", deficit: 0.2 },
  { key: "moderately accessible", deficit: 0.45 },
  { key: "remote", deficit: 0.7 },
  { key: "very remote", deficit: 0.9 },
  { key: "extremely remote", deficit: 1 },
] as const;

export type Power = (typeof POWER)[number]["key"];
export type Water = (typeof WATER)[number]["key"];
export type Locality = (typeof LOCALITY)[number]["key"];

/** The choices of each field, in the engine's order. */
export const CHOICES = {
  power_source: POWER.map((step) => step.key),
  water_source: WATER.map((step) => step.key),
  locality: LOCALITY.map((step) => step.key),
} as const satisfies Record<ChoiceField, readonly string[]>;

/** The 13 details, every one known. */
export type Details = Readonly<
  Record<CountField, number> & { power_source: Power; water_source: Water; locality: Locality }
>;

/** The choice a record's own text falls under, or null when it is not on the scale. */
export function choiceOf(field: ChoiceField, text: string): string | null {
  const said = text.trim().toLowerCase();
  if (field === "locality") return LOCALITY.find((step) => step.key === said)?.key ?? null;
  const scale: readonly { key: string; words: readonly string[] }[] =
    field === "power_source" ? POWER : WATER;
  return scale.find((step) => step.words.some((word) => said.includes(word)))?.key ?? null;
}

export const NEED_PARTS = [
  "permanent_classroom_deficit",
  "teacher_housing_deficit",
  "facility_presence_deficit",
  "service_deficit",
  "locality_disadvantage",
] as const;
export type NeedPart = (typeof NEED_PARTS)[number];
export type NeedPartValues = Readonly<Record<NeedPart, number>>;

/** One minus a share held to 0..1: more houses than teachers is no shortfall, not a negative one. */
const shortfall = (have: number, of: number) => 1 - Math.min(Math.max(have / of, 0), 1);
const deficitOf = <K extends string>(scale: readonly { key: K; deficit: number }[], key: K) =>
  scale.find((step) => step.key === key)!.deficit;

export function needPartsOf(d: Details): NeedPartValues {
  const present = FACILITY_FIELDS.filter((field) => d[field] > 0).length;
  return {
    permanent_classroom_deficit: shortfall(d.permanent_classrooms, d.total_classrooms),
    teacher_housing_deficit: shortfall(d.teacher_houses, d.teachers),
    facility_presence_deficit: 1 - present / FACILITY_FIELDS.length,
    service_deficit: (deficitOf(POWER, d.power_source) + deficitOf(WATER, d.water_source)) / 2,
    locality_disadvantage: deficitOf(LOCALITY, d.locality),
  };
}

/** School need, N: the equal mean of its five parts, summed in the engine's order. */
export const needOf = (parts: NeedPartValues): number =>
  NEED_PARTS.reduce((sum, part) => sum + parts[part], 0) / NEED_PARTS.length;

/* ------------------------------------------------- what a stored record gives */

type StoredInputs = InputsResponse["schools"][number]["inputs"];

/**
 * What the record gives for one detail: a value the method can use; nothing; or a value that needs checking, as the
 * record writes it. A value that needs checking never fills its box: left alone it would count. So a 0 for the
 * permanent classrooms, usable by itself, needs checking beside a total of 0, where it says as little as the total does
 * and would give the school the largest shortfall there is.
 */
export type Recorded =
  | { readonly state: "known"; readonly value: string }
  | { readonly state: "missing" }
  | { readonly state: "check"; readonly said: string };

export function recordedDetail(inputs: StoredInputs, field: DetailField): Recorded {
  const raw = inputs[field];
  if (raw === null || raw === undefined || String(raw).trim() === "") return { state: "missing" };
  const said = String(raw).trim();
  if (field === "power_source" || field === "water_source" || field === "locality") {
    const choice = choiceOf(field, said);
    return choice ? { state: "known", value: choice } : { state: "check", said };
  }
  const count = Number(raw);
  if (!Number.isInteger(count) || count < 0 || (count === 0 && ABOVE_ZERO.has(field)))
    return { state: "check", said };
  if (field === "permanent_classrooms" && typeof inputs.total_classrooms === "number") {
    if (inputs.total_classrooms <= 0 || count > inputs.total_classrooms) return { state: "check", said };
  }
  return { state: "known", value: said };
}
