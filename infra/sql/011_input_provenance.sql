-- Where each Mosaic-supplied value of an input version came from: one row per school and Mosaic field.
-- A version loaded from Mosaic's school dataset (load_screening_inputs --mosaic-release) fills it in the load's own
-- transaction. A version loaded only from the study's files has no rows here.
--
-- The value itself stays in screening_inputs, in the engine's unit. This table holds what Mosaic said about it:
-- its status, its confidence level and reason code, and the source IDs of its column.
-- A status that carries no value (not_recorded, not_applicable, missing, failed) is why the input is null.
-- A withheld value is never loaded, so it never appears here.
--
-- Additive and re-runnable.

begin;

create table if not exists screening_input_provenance (
    input_version text not null references screening_input_versions (input_version) on delete cascade,
    school_id text not null references school_crosswalk (school_id),
    field_name text not null check (
        field_name in (
            'walking_catchment_population',
            'aqi_p95_selected',
            'emissions_co2e_100yr_10km_tonnes',
            'water_flooded_vegetation_fraction_500m',
            'district_luminosity_area_integral',
            'conflict_population_exposure'
        )
    ),
    source_column text not null,
    status text not null check (
        status in ('measured', 'none_found', 'not_recorded', 'not_applicable', 'missing', 'failed')
    ),
    confidence_level text not null check (confidence_level in ('high', 'medium', 'low', 'unknown')),
    reason_code text not null,
    source_ids text[] not null,
    primary key (input_version, school_id, field_name)
);

alter table public.screening_input_provenance enable row level security;
revoke all privileges on table public.screening_input_provenance from anon, authenticated;

commit;
