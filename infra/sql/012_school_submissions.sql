-- What readers of the web app send the research team: the missing details of a study school, or a school from outside
-- the study, with who is sending it. `POST /api/v1/submissions` is the only writer, and no route reads the table.
-- The research team reviews the rows in the Supabase table editor (docs/release-runbook.md, "School submissions").
--
-- A row never changes the study: screening_inputs and every stored run are untouched whatever its status.
-- It holds only what the reader entered or saw. No rank, address of a computer or browser name is stored.
-- The checks mirror the API's model and the web form (services/api/tests/test_submissions.py holds the three together),
-- so a row written by hand is held to them too. Lengths count characters (code points), not bytes.
--
-- Additive and re-runnable.

begin;

create table if not exists school_submissions (
    -- Made by the browser before it sends, so sending the same thing again after a lost answer stores it once.
    id uuid primary key,
    received_at timestamptz not null default now(),
    kind text not null check (kind in ('study', 'new')),
    -- The permanent ID of a study school. A school from outside the study has none.
    school_id text references school_crosswalk (school_id),
    school_name text not null,
    -- A study record can leave these blank. The web form asks for both for a new school.
    province text,
    district text,

    total_classrooms integer not null check (total_classrooms between 1 and 9999),
    permanent_classrooms integer not null check (permanent_classrooms between 0 and 9999),
    teachers integer not null check (teachers between 1 and 9999),
    teacher_houses integer not null check (teacher_houses between 0 and 9999),
    libraries integer not null check (libraries between 0 and 9999),
    workshops integer not null check (workshops between 0 and 9999),
    practical_skills_buildings integer not null check (practical_skills_buildings between 0 and 9999),
    home_economics_buildings integer not null check (home_economics_buildings between 0 and 9999),
    computer_labs integer not null check (computer_labs between 0 and 9999),
    specialized_classrooms integer not null check (specialized_classrooms between 0 and 9999),
    power_source text not null check (power_source in ('generator', 'solar', 'hydro', 'grid')),
    water_source text not null check (water_source in ('surface', 'tank', 'piped')),
    locality text not null check (
        locality in (
            'highly accessible', 'accessible', 'moderately accessible', 'remote', 'very remote', 'extremely remote'
        )
    ),

    -- The data version on the reader's screen. No foreign key: a version can be deleted, and the row must stay.
    input_version text not null,

    contributor_name text not null,
    contributor_email text not null,
    contributor_organisation text not null,

    -- The research team's own columns.
    status text not null default 'new' check (status in ('new', 'checking', 'accepted', 'declined')),
    review_note text,
    reviewed_at timestamptz,

    constraint submission_kind_and_school_id check ((kind = 'study') = (school_id is not null)),
    constraint submission_new_school_has_a_place check (
        kind = 'study' or (province is not null and district is not null)
    ),
    constraint submission_permanent_within_total check (permanent_classrooms <= total_classrooms),
    constraint submission_text_lengths check (
        char_length(school_name) <= 120
        and char_length(province) <= 120
        and char_length(district) <= 120
        and char_length(input_version) <= 100
        and char_length(contributor_name) <= 100
        and char_length(contributor_email) <= 254
        and char_length(contributor_organisation) <= 120
    ),
    -- Each text has a character that shows. The set is the API's UNSEEN (app/models/submissions.py): spaces, what Unicode
    -- says to ignore when drawing, and the blank braille cell. Written out, because what \s means depends on the locale.
    -- The texts are joined by line breaks, which none may hold, so a blank one is nothing but the set between two breaks.
    constraint submission_text_not_blank check (
        concat(
            E'\n',
            concat_ws(
                E'\n',
                school_name, province, district, input_version, contributor_name, contributor_organisation
            ),
            E'\n'
        ) !~ '\n[\u0001-\u0020\u007f-\u00a0\u00ad\u034f\u061c\u115f-\u1160\u1680\u17b4-\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e0fff]*\n'
    ),
    -- The API's REFUSED: control characters, the two line separators Unicode keeps apart from them, and the characters
    -- that change the direction of the text around them.
    constraint submission_text_on_one_line check (
        concat(
            school_name, province, district, input_version,
            contributor_name, contributor_email, contributor_organisation
        ) !~ '[\u0001-\u001f\u007f-\u009f\u061c\u200e-\u200f\u2028-\u202e\u2066-\u2069]'
    ),
    -- One @ with text on both sides, a dot after it and no spaces, as the form asks; nothing stricter.
    constraint submission_email_shape check (
        contributor_email ~ '^[^\u0020\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000@]+@[^\u0020\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000@]*\.[^\u0020\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000@]*$'
    )
);

comment on table school_submissions is 'What readers sent the research team about a school. Holds personal details: never export it to a public place.';
comment on column school_submissions.status is 'new: not looked at. checking: being checked with the contributor. accepted: the details were confirmed. declined: they will not be used. None of them changes the study.';

-- What the API's two caps count: the last day, which the daily cap keeps short, and one address within it.
create index if not exists school_submissions_received_idx on school_submissions (received_at);

alter table public.school_submissions enable row level security;
revoke all privileges on table public.school_submissions from anon, authenticated;

commit;
