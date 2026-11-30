-- The default input version becomes a stored choice.
-- Before this file the API served the newest loaded version to any caller that named none,
-- so loading a new version switched every reader's list at once.
-- Now one row carries is_default. A load sets it only when it is the first version in a database that holds none;
-- otherwise only set_default_input_version moves it.
--
-- Re-runnable: the column and the index are "if not exists", and a version is marked only when none is.
-- A second apply therefore keeps the default an operator chose, even when it is not the newest version.
-- No new table, so the lockdown of 005 still covers everything here.

begin;

alter table screening_input_versions add column if not exists is_default boolean not null default false;

-- At most one default. The index holds only the marked row.
create unique index if not exists screening_input_versions_one_default
    on screening_input_versions (is_default) where is_default;

-- Keep what readers see today: the version the API served as its default before this file.
update screening_input_versions
set is_default = true
where input_version = (
        select input_version from screening_input_versions order by created_at desc, input_version desc limit 1
    )
    and not exists (select 1 from screening_input_versions where is_default);

comment on column screening_input_versions.is_default is 'The version the API serves when a request names none. At most one row is true. Only set_default_input_version moves it; a load sets it only when it is the first version in an empty database.';

commit;
