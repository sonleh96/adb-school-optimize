-- The permanent ID of every school, from the approved crosswalk (docs/school-crosswalk.md).
-- Additive and re-runnable. screening_inputs and every stored run are not touched: an input version's rows are
-- resolved to an ID when they are read, by their name through normalize_join_key.
--
-- The rows are filled by app.ingestion.load_school_crosswalk from a file kept outside the repository.
-- An ID never changes its school and never disappears; the loader refuses a file that would do either.

begin;

create table if not exists school_crosswalk (
    school_id text primary key check (school_id ~ '^PNG-SEC-[0-9]{4}$'),
    school_name text not null check (school_name !~ '^\s*$'),
    school_name_norm text generated always as (normalize_join_key(school_name)) stored,
    longitude double precision not null check (longitude between -180 and 180),
    latitude double precision not null check (latitude between -90 and 90),
    admin2_code text,
    mosaic_entity_id text,
    -- A name that two IDs share would leave every version holding it unresolvable.
    unique (school_name_norm)
);

alter table public.school_crosswalk enable row level security;
revoke all privileges on table public.school_crosswalk from anon, authenticated;

commit;
