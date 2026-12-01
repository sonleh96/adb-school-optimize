"""Response models of the screening API.

Every rank travels with the scope label and count of its cohort, and every list with the manifest of its run.
Optional fields mean "unknown" or "not defined for this cohort", never zero.
"""

from __future__ import annotations

import datetime as dt
import uuid
from enum import Enum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field
from school_scoring.screening import Cohort, Component, GateFailure, PolicyRole, Provenance


class Out(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Stored(Out):
    """A model filled from stored JSON. A newer engine may add fields to what it stores, and reading must not break on them."""

    model_config = ConfigDict(extra="ignore", frozen=True)


class Placement(str, Enum):
    """Where an interval school sits in the list: at its lower or its upper score bound."""

    LOWER = "lower"
    UPPER = "upper"


class ScopeCode(str, Enum):
    """Which cohort a rank counts, as a code to branch on. The label beside it is for reading, not for parsing.

    The engine writes one label per kind of scope (``point_rank_scope`` and ``rank_bounds_scope`` in the engine's
    ``engine`` module, and the comparison's ``CommonCohort.scope``), and a rank field has exactly one kind: a point
    rank counts the schools that are complete under its rule, rank bounds count the eligible schools, and a compared
    rank counts the schools complete under both rules. The code is chosen by the field, never read from the label.
    """

    COMPLETE_UNDER_RULE = "complete_under_rule"
    ELIGIBLE = "eligible"
    COMMON_COMPLETE_COHORT = "common_complete_cohort"


class RowPlacement(str, Enum):
    """How a listed row got its position. Only complete schools are placed exactly."""

    POINT = "point"
    LOWER = "lower"
    UPPER = "upper"
    QUEUE = "queue"


# ---------------------------------------------------------------------------------------------
# Rules and input versions.
# ---------------------------------------------------------------------------------------------


class WeightOut(Stored):
    component: Component
    fraction: str
    value: float


class RuleOut(Out):
    rule_id: str
    label: str
    provenance: Provenance
    policy_role: PolicyRole
    score_kind: str
    formula: str
    weights: list[WeightOut]
    primary_sort_key: Component | None
    maximum_components: list[Component]
    maximum_share: str
    uses_urgency: bool
    is_default: bool
    available_input_versions: list[str]
    persistence_by_input_version: dict[str, str] = Field(
        description="For each input version that has persistence numbers for this rule, the experiment behind them. "
        "Empty for a rule that has none: only additive_u and additive_no_u can."
    )


# What each rule's persistence numbers may and may not be taken to say. Each set carries the wording of its own rule,
# because the two experiments answer different questions: the circulated one included urgency, the revised one did not.
PERSISTENCE_LIMITATIONS: dict[str, str] = {
    "additive_u": (
        "This count belongs to the circulated paper's urgency-included experiment. "
        "It must not be relabelled as an urgency-omitted result."
    ),
    "additive_no_u": (
        "This is the revised paper's six-component run. "
        "It is a revised sensitivity result, not an isolated estimate of urgency's effect."
    ),
}


# What a persistence frequency is and is not. The export's method record and the API's field descriptions say the same.
FREQUENCY_CAVEAT = (
    "A frequency is a share of draws under declared scenarios, not a probability that a school needs help."
)


def persistence_adjacent_rule(standard_errors: int) -> str:
    """The definition of threshold-adjacent for a set whose paper uses a band of ``standard_errors`` standard errors."""
    band = {1: "one standard error", 2: "two standard errors"}[standard_errors]
    return (
        f"A persistent school is threshold-adjacent when its lowest frequency is less than {band} above "
        "the threshold. The standard error is sqrt(threshold * (1 - threshold) / draws), the Monte Carlo error of a "
        "frequency at the threshold, so such a school could fall below the line on another run of the draws."
    )


class PersistenceSettingOut(Out):
    setting_id: str
    top_level_concentration: float
    school_need_concentration: float


class PersistenceOut(Out):
    """Where the persistence flag of one rule on an input version came from and how it was drawn.

    A school is a persistent candidate when its lower top-20 frequency is at or above ``threshold`` in every setting.
    ``rule_id`` names the one rule the flag describes, ``experiment_id`` the experiment behind it, and ``limitation``
    says what it may not be taken to mean. The API serves a rule's flag nowhere else and for no other rule.
    """

    rule_id: str
    experiment_id: str
    source_path: str
    source_sha256: str
    draws: int
    threshold: float
    settings: list[PersistenceSettingOut]
    standard_error: float
    adjacency_standard_errors: int = Field(
        description="A persistent school is threshold-adjacent when it is within this many standard errors of the threshold."
    )
    threshold_adjacent_rule: str
    limitation: str


# ---------------------------------------------------------------------------------------------
# Where an input version's values came from.
# ---------------------------------------------------------------------------------------------

# What a reader calls each source a Mosaic release names, by release and source ID. Mosaic's ``list_sources`` gives
# the full title; these are the short names the help text and method details print. A source ID of a release missing
# here is printed as its ID, so a new release never borrows another release's source version.
MOSAIC_SOURCE_NAMES: dict[tuple[str, str], str] = {
    ("PNG-2025.2", "population.PNG"): "WorldPop R2025A",
    ("PNG-2025.2", "roads.PNG"): "OpenStreetMap roads from Geofabrik",
    ("PNG-2025.2", "air_quality.PNG"): "CAMS forecasts",
    ("PNG-2025.2", "emissions.PNG"): "Climate TRACE v5.10.0",
    ("PNG-2025.2", "land_cover_dynamic_world.PNG"): "Dynamic World 2025",
    ("PNG-2025.2", "night_lights_monthly.PNG"): "VIIRS monthly night lights",
    ("PNG-2025.2", "conflict.PNG"): "UCDP GED 26.1",
}
# Sources that only place the school, the app's own crosswalk and the school's mapped point, which a column names
# beside the source of its value. Readers are told where the value comes from, so these are left out of its names.
MOSAIC_PLACING_SOURCES = frozenset({"school_app_crosswalk.PNG", "entities_osm.PNG"})


class SourceKind(str, Enum):
    STUDY_FILE = "study_file"
    MOSAIC_DATASET = "mosaic_dataset"


class MosaicFieldOut(Out):
    """One input Mosaic supplied to a version: the sources its column names, and how Mosaic rated its values."""

    field: str
    source_ids: list[str] = Field(description="Mosaic's source IDs for the column, the crosswalk's included.")
    source_names: list[str] = Field(
        description="Short names of the sources the value comes from, in Mosaic's order, without the sources "
        "that only place the school."
    )
    statuses: dict[str, int] = Field(description="How many schools have each Mosaic status for this input.")
    confidence_levels: dict[str, int] = Field(
        description="How many measured values have each Mosaic confidence level. Other statuses carry no value "
        "to rate."
    )


class InputSourceOut(Out):
    """One entry of the version's manifest: a study file, or the Mosaic dataset body the version was built from."""

    kind: SourceKind
    name: str
    path: str | None = Field(description="A study file's path under its root. Null for a Mosaic dataset.")
    release: str | None = Field(
        description="The exact Mosaic release, such as PNG-2025.2. Null for a study file."
    )
    dataset_version: str | None
    sha256: str
    fields: list[MosaicFieldOut] = Field(
        description="The inputs a Mosaic dataset supplied, in the engine's field order. Empty for a study file."
    )


class InputVersionOut(Out):
    input_version: str
    description: str | None
    input_sha256: str
    record_count: int
    created_at: dt.datetime
    is_default: bool
    rules_available: list[str]
    persistence: list[PersistenceOut] = Field(
        description="Provenance of the persistent-candidate flag of each rule that has one on this version, "
        "ordered by rule id. Empty when this version has none."
    )
    sources: list[InputSourceOut] = Field(
        description="What the version was built from, in manifest order: the study's files, and for a Mosaic "
        "version the dataset with its release."
    )


class RulesResponse(Out):
    default_rule_id: str
    rules: list[RuleOut]
    input_versions: list[InputVersionOut]


class InputVersionsResponse(Out):
    default_input_version: str | None = Field(
        description="The version an operator marked as the default, served when a request names none. "
        "Null when nothing is loaded or no version is marked; loading a version never changes it."
    )
    input_versions: list[InputVersionOut]


# ---------------------------------------------------------------------------------------------
# A run and its manifest.
# ---------------------------------------------------------------------------------------------


class RunOut(Out):
    run_id: uuid.UUID
    input_version: str
    rule_id: str
    input_sha256: str
    anchors_sha256: str
    package_version: str
    created_at: dt.datetime


class AnchorOut(Stored):
    component: Component
    name: str
    source_field: str
    transformation: str
    n_records: int
    n_valid: int
    p05: float | None
    p95: float | None
    degenerate: bool


class ManifestOut(Stored):
    """The run manifest as the engine wrote it. Parsed once, when it leaves the database."""

    rule_id: str
    rule_label: str
    provenance: Provenance
    policy_role: PolicyRole
    rule_formula: str
    score_kind: str
    uses_urgency: bool
    weights: list[WeightOut]
    primary_sort_key: Component | None
    sort_columns: list[str]
    maximum_components: list[Component]
    maximum_share: str
    anchors: list[AnchorOut]
    degenerate_anchors: list[str]
    anchors_sha256: str
    tie_rule: str
    point_rank_scope: str
    point_rank_scope_code: ScopeCode
    point_rank_count: int
    rank_bounds_scope: str
    rank_bounds_scope_code: ScopeCode
    rank_bounds_count: int
    cohort_counts: dict[str, int]
    input_sha256: str
    package_version: str

    @classmethod
    def from_stored(cls, manifest: dict[str, Any]) -> ManifestOut:
        return cls.model_validate(
            {
                **manifest,
                "cohort_counts": dict(manifest["cohort_counts"]),
                "point_rank_scope_code": ScopeCode.COMPLETE_UNDER_RULE,
                "rank_bounds_scope_code": ScopeCode.ELIGIBLE,
            }
        )


# ---------------------------------------------------------------------------------------------
# One school under one rule.
# ---------------------------------------------------------------------------------------------


class SchoolIdentityOut(Out):
    school_key: str
    school_id: uuid.UUID | None
    source_school_name: str
    province: str | None
    district: str | None
    locality: str | None
    latitude: float | None
    longitude: float | None


class ComponentsOut(Stored):
    """The components of a rule that does not read urgency. There is no ``U`` key at all."""

    N: float | None
    A: float | None
    R: float | None
    Q: float | None
    E: float | None
    L: float | None


class ComponentsWithUrgencyOut(ComponentsOut):
    U: float | None


class NeedPartsOut(Stored):
    permanent_classroom_deficit: float | None
    teacher_housing_deficit: float | None
    facility_presence_deficit: float | None
    service_deficit: float | None
    locality_disadvantage: float | None


class AreaPartsOut(Stored):
    progression_g10_deficit: float | None
    progression_g12_deficit: float | None
    secondary_participation_deficit: float | None
    activity_scale_deficit: float | None
    conflict_exposure: float | None
    female_disadvantage: float | None


class ContributionOut(Stored):
    component: Component
    weight: float
    lower: float
    upper: float


class MaximumTermOut(Stored):
    share: float
    value: float
    attained_by: list[Component]
    contribution: float


class ScoresOut(Out):
    lower: float | None
    upper: float | None
    point: float | None
    sort_key_primary: float | None


class PointRankOut(Out):
    rank: int | None
    scope: str
    scope_code: ScopeCode
    count: int


class RankBoundsOut(Out):
    best: int | None
    worst: int | None
    scope: str
    scope_code: ScopeCode
    count: int


class SchoolResultOut(Out):
    """One school under one rule: what the engine produced, with every rank labeled by its scope."""

    cohort: Cohort
    gate_failures: list[GateFailure]
    components: ComponentsWithUrgencyOut | ComponentsOut
    need_parts: NeedPartsOut
    area_parts: AreaPartsOut
    contributions: list[ContributionOut]
    need_part_contributions: NeedPartsOut | None
    maximum_term: MaximumTermOut | None
    scores: ScoresOut
    point_rank: PointRankOut
    rank_bounds: RankBoundsOut


class ListedRowOut(SchoolResultOut):
    display_order: int = Field(
        description="Place of this row in the full unfiltered display. It is not a rank and it does not change with a filter."
    )
    placement: RowPlacement
    school: SchoolIdentityOut


class PersistenceFrequencyOut(Out):
    """A school's lower top-20 frequency under one setting of the draws."""

    setting_id: str = Field(
        description="The setting, as named in the ``settings`` of the rule's persistence provenance, which states "
        "its concentrations."
    )
    frequency: float = Field(
        description=f"The share of draws in which the school stayed in the top 20 at its lower score. {FREQUENCY_CAVEAT}"
    )


class PersistenceFlagsOut(Out):
    """What the experiment says about one school under the rule it was run for. All null when it was not in it."""

    persistent_candidate: bool | None = Field(
        description="True or false from the experiment's lower top-20 frequencies; null when the school was not in the "
        "experiment or this input version has no persistence numbers for the rule. It describes the rule of the "
        "list or entry it sits in, and no other."
    )
    lowest_top20_frequency: float | None = Field(
        description="The school's lowest lower top-20 frequency over the settings."
    )
    threshold_adjacent: bool | None = Field(
        description="True for a persistent school whose lowest frequency is within the rule's band above the "
        "threshold (see the provenance block); false for any other school of the experiment."
    )
    top20_frequencies: list[PersistenceFrequencyOut] | None = Field(
        description="The school's lower top-20 frequency under each setting, in the order of the provenance's "
        "``settings``. The flag is true when every one is at or above the threshold, so these show how close the "
        f"school is to the line. {FREQUENCY_CAVEAT} Null, never zeros, when the school was not in the experiment or "
        "this input version has no persistence numbers for the rule."
    )


class ListedRowWithPersistenceOut(ListedRowOut, PersistenceFlagsOut):
    """A row of a list whose rule can have persistence numbers. Rows of every other rule have none of the keys at all."""


# ---------------------------------------------------------------------------------------------
# Endpoint responses.
# ---------------------------------------------------------------------------------------------


class FiltersOut(Out):
    province: str | None
    district: str | None


class ResultsResponse(Out):
    run: RunOut
    manifest: ManifestOut
    placement: Placement
    filters: FiltersOut
    filters_note: str
    total_schools: int
    returned_schools: int
    rows: list[ListedRowWithPersistenceOut | ListedRowOut]


class PersistenceResultsResponse(ResultsResponse):
    """The list of a rule that can have persistence numbers: the flag on each row and the provenance of its set.

    ``persistence`` is null when the input version has no set for the rule. Lists of other rules have no such key.
    """

    persistence: PersistenceOut | None


class RuleSummaryOut(Out):
    rule_id: str
    label: str
    provenance: Provenance
    policy_role: PolicyRole
    score_kind: str
    uses_urgency: bool


class SchoolRuleResultOut(Out):
    rule: RuleSummaryOut
    run: RunOut
    point_rank_scope: str
    point_rank_scope_code: ScopeCode
    rank_bounds_scope: str
    rank_bounds_scope_code: ScopeCode
    result: SchoolResultOut


class SchoolRuleResultWithPersistenceOut(SchoolRuleResultOut, PersistenceFlagsOut):
    """The entry of a rule that can have persistence numbers. The flag sits in the entry of its own rule and nowhere
    else, so it cannot be read as another rule's."""


class ValueProvenanceOut(Out):
    """What Mosaic said about one of the school's inputs. A ``none_found`` value is a looked-for absence, such as no
    emission source within 10 km; ``not_recorded``, ``not_applicable``, ``missing`` and ``failed`` are why an input
    is null."""

    field: str
    status: str
    confidence_level: str
    reason_code: str


class SchoolDetailOut(Out):
    school: SchoolIdentityOut
    inputs: dict[str, float | str | None]
    rules: list[SchoolRuleResultWithPersistenceOut | SchoolRuleResultOut]
    provenance: list[ValueProvenanceOut] = Field(
        description="Each Mosaic-supplied input's status and confidence, in the engine's field order. Empty for a "
        "version built only from the study's files."
    )


class SchoolDetailResponse(SchoolDetailOut):
    """One school, found by its ``school_key``."""

    input_version: str
    input_sha256: str


class LinkedSchoolsResponse(Out):
    """Every school of the input version that is linked to one ``schools`` row. Normally one."""

    school_id: uuid.UUID
    input_version: str
    input_sha256: str
    schools: list[SchoolDetailOut]


class InputSchoolOut(Out):
    """A school's key and exact name, with its stored inputs in the shape of ``SchoolDetailOut.inputs``.

    ``legacy_keys`` are the keys the school had before permanent IDs, one per version served then, whatever version
    this is, so a client can open an older link or saved view on the school's ID. Kept for one release cycle.
    """

    school_key: str
    legacy_keys: list[str]
    source_school_name: str
    inputs: dict[str, float | str | None]


class InputsResponse(Out):
    """The stored inputs of every school of an input version, in the order they were supplied."""

    input_version: str
    input_sha256: str
    schools: list[InputSchoolOut]


class TopKOut(Out):
    k: int
    overlap: int
    jaccard: float | None
    size_a: int
    size_b: int


class PairwiseMetricsOut(Out):
    n: int
    spearman_rank: float | None
    kendall_tau: float | None
    pairwise_discordance: float | None
    median_absolute_rank_shift: float | None
    maximum_absolute_rank_shift: float | None
    top_k: list[TopKOut]


class CommonRankOut(Out):
    school: SchoolIdentityOut
    rank_a: int
    rank_b: int
    rank_scope: str
    rank_scope_code: ScopeCode


class TopChangeOut(Out):
    status: str
    school: SchoolIdentityOut
    rank_a: int
    rank_b: int
    rank_scope: str
    rank_scope_code: ScopeCode
    score_a: float
    score_b: float


class IntervalBoundsOut(Out):
    cohort: Cohort
    score_lower: float | None
    score_upper: float | None
    rank_best: int | None
    rank_worst: int | None
    rank_bounds_scope: str
    rank_bounds_scope_code: ScopeCode


class IntervalSchoolOut(Out):
    school: SchoolIdentityOut
    under_a: IntervalBoundsOut
    under_b: IntervalBoundsOut


class ExcludedSchoolOut(Out):
    """A school the comparison does not rank, because it is not complete under both rules."""

    school: SchoolIdentityOut
    cohort_a: Cohort
    cohort_b: Cohort
    reason: str


class CompareResponse(Out):
    input_version: str
    input_sha256: str
    run_a: RunOut
    run_b: RunOut
    common_cohort_scope: str
    common_cohort_scope_code: ScopeCode
    common_cohort_count: int
    metrics: PairwiseMetricsOut
    ranks: list[CommonRankOut]
    entrants: list[TopChangeOut]
    exits: list[TopChangeOut]
    excluded_schools: list[ExcludedSchoolOut]
    interval_schools: list[IntervalSchoolOut]
