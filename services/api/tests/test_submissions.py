"""School submissions, on a real database through the real application. Modes: SUBMISSIONS_FAILURE_MODES.md.

Every person, school and value here is invented.
"""

from __future__ import annotations

import json
import logging
import os
import re
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from typing import get_args

import jwt
import psycopg
import pytest
from app.models import submissions as model
from app.settings import get_settings
from screening_api_helpers import load_synthetic
from screening_db_helpers import SQL_DIR, VERSION, rows, scalar, snapshot

WEB = Path(__file__).resolve().parents[3] / "apps" / "web"
FIXTURE = WEB / "e2e" / "fixtures" / "submissions.json"
MIGRATION = SQL_DIR / "012_school_submissions.sql"
URL = "/api/v1/submissions"
# A person whose every detail can be looked for in a log.
WHO = {"name": "Zelda Quill", "email": "zelda.quill@example.org", "organisation": "Quill Office"}
DETAILS = {
    "total_classrooms": 8,
    "permanent_classrooms": 6,
    "teachers": 12,
    "teacher_houses": 5,
    "libraries": 1,
    "workshops": 0,
    "practical_skills_buildings": 0,
    "home_economics_buildings": 0,
    "computer_labs": 1,
    "specialized_classrooms": 1,
    "power_source": "generator",
    "water_source": "tank",
    "locality": "remote",
}
WAITING, LISTED = "Zed queue", "UPPER Case School"


@pytest.fixture
def switched_on(monkeypatch):
    monkeypatch.setenv("SUBMISSIONS_ENABLED", "true")
    get_settings.cache_clear()


@pytest.fixture
def study(switched_on, api, connection):
    return load_synthetic(connection)


def new_school(**changes) -> dict:
    body = {
        "id": str(uuid.uuid4()),
        "kind": "new",
        "school_name": "Example Hill",
        "province": "North",
        "district": "Elsewhere",
        "input_version": VERSION,
        "details": dict(DETAILS),
        "contributor": dict(WHO),
    }
    return {**body, **changes}


def study_school(study, name: str = WAITING, **changes) -> dict:
    body = {k: v for k, v in new_school().items() if k not in ("school_name", "province", "district")}
    return {**body, "kind": "study", "school_id": study.keys[name], **changes}


def stored(connection) -> list[dict]:
    return rows(connection, "select * from school_submissions order by received_at")


def code(response) -> str:
    return response.json()["error"]["code"]


# ---------------------------------------------------------------------------------------------
# The table.
# ---------------------------------------------------------------------------------------------

ROW = {
    "kind": "new",
    "school_id": None,
    "school_name": "Example Hill",
    "province": "North",
    "district": "Elsewhere",
    **DETAILS,
    "input_version": VERSION,
    "contributor_name": WHO["name"],
    "contributor_email": WHO["email"],
    "contributor_organisation": WHO["organisation"],
}


def insert(connection, **changes):
    row = {"id": uuid.uuid4(), **ROW, **changes}
    names = ", ".join(row)
    connection.execute(
        f"insert into school_submissions ({names}) values ({', '.join(f'%({n})s' for n in row)})", row
    )


@pytest.mark.parametrize(
    "changes",
    [
        {"kind": "other"},
        {"kind": "study"},
        {"school_id": "PNG-SEC-9001"},
        {"province": None},
        {"district": None},
        {"total_classrooms": 0, "permanent_classrooms": 0},
        {"teachers": 0},
        {"teachers": 10_000},
        {"libraries": -1},
        {"permanent_classrooms": 9},
        {"computer_labs": None},
        {"power_source": "candles"},
        {"water_source": "ocean"},
        {"locality": "Remote"},
        {"status": "done"},
        {"school_name": " "},
        {"contributor_name": ""},
        {"contributor_organisation": "\t"},
        {"contributor_name": "Zelda\nBcc: x"},
        {"contributor_organisation": "Office\u2028x"},
        {"province": "North\x85"},
        {"contributor_email": "zelda.example.org"},
        {"contributor_email": "zelda@example"},
        {"contributor_email": "z@a@example.org"},
        {"contributor_email": "ze lda@example.org"},
    ],
    ids=str,
)
def test_the_table_refuses_what_the_form_refuses(connection, changes):
    connection.execute(
        "insert into school_crosswalk (school_id, school_name, longitude, latitude) "
        "values ('PNG-SEC-9001', 'Base', 147, -6)"
    )
    insert(connection)  # the row itself is good
    with pytest.raises(psycopg.errors.IntegrityError):
        insert(connection, **changes)


def test_the_data_api_roles_hold_nothing_on_the_table(connection):
    assert scalar(
        connection, "select relrowsecurity from pg_class where oid = 'public.school_submissions'::regclass"
    )
    assert scalar(connection, "select count(*) from pg_policies where tablename = 'school_submissions'") == 0
    insert(connection)
    for role in ("anon", "authenticated"):
        for privilege in ("select", "insert", "update", "delete", "truncate", "references", "trigger"):
            assert not scalar(
                connection, "select has_table_privilege(%s, 'school_submissions', %s)", (role, privilege)
            )
        connection.execute(f"set role {role}")
        try:
            for statement in ("select * from school_submissions", "delete from school_submissions"):
                with pytest.raises(psycopg.errors.InsufficientPrivilege):
                    connection.execute(statement)
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                insert(connection)
        finally:
            connection.execute("reset role")


def test_applying_the_migration_again_changes_nothing(connection):
    def shape():
        return rows(
            connection,
            "select conname, pg_get_constraintdef(oid) as def from pg_constraint "
            "where conrelid = 'school_submissions'::regclass "
            "union all select indexname, indexdef from pg_indexes where tablename = 'school_submissions' order by 1",
        )

    insert(connection)
    before, kept = shape(), stored(connection)
    # Supabase can hand a new table to the Data API roles; applying the file again takes it back.
    connection.execute("grant all on school_submissions to anon, authenticated")
    connection.execute(MIGRATION.read_text(encoding="utf-8"))
    assert shape() == before
    assert stored(connection) == kept
    assert not scalar(connection, "select has_table_privilege('anon', 'school_submissions', 'select')")


# ---------------------------------------------------------------------------------------------
# The form, the API and the table keep the same rules.
# ---------------------------------------------------------------------------------------------


def test_the_form_the_api_and_the_table_share_their_limits_and_count_characters_alike(study, api, connection):
    source = (WEB / "lib" / "your-schools" / "limits.ts").read_text(encoding="utf-8")
    form = {name: int(value) for name, value in re.findall(r"^  (\w+): (\d+),", source, re.M)}
    assert form == {
        "count": model.COUNT_MAX,
        "school": model.SCHOOL_TEXT_MAX,
        "name": model.NAME_MAX,
        "email": model.EMAIL_MAX,
        "organisation": model.ORGANISATION_MAX,
    }
    # A character outside the first plane is one character, though JavaScript's own length says 2 and UTF-8 4 bytes.
    for wide in ("a", "é", "\U0001f3eb"):

        def text(limit, wide=wide):
            return wide * limit

        def address(limit, wide=wide):
            return wide * (limit - len("@example.org")) + "@example.org"

        fits = new_school(
            school_name=text(form["school"]),
            province=text(form["school"]),
            district=text(form["school"]),
            details={**DETAILS, "teachers": form["count"]},
            contributor={
                "name": text(form["name"]),
                "email": address(form["email"]),
                "organisation": text(form["organisation"]),
            },
        )
        assert api.post(URL, json=fits).status_code == 201, api.post(URL, json=fits).text
        for field, make in (("name", text), ("email", address), ("organisation", text)):
            value = make(form[field] + 1)
            over = new_school(contributor={**WHO, field: value})
            assert api.post(URL, json=over).status_code == 422, field
            with pytest.raises(psycopg.errors.CheckViolation):
                insert(connection, **{f"contributor_{field}": value})
        for field in ("school_name", "province", "district"):
            value = text(form["school"] + 1)
            assert api.post(URL, json=new_school(**{field: value})).status_code == 422, field
            with pytest.raises(psycopg.errors.CheckViolation):
                insert(connection, **{field: value})
    # The longest body the form can make is under the cap on a body.
    assert len(json.dumps(fits, ensure_ascii=False).encode()) < 8 * 1024


def test_the_form_the_api_and_the_table_share_their_choices(connection):
    source = (WEB / "lib" / "your-schools" / "needs.ts").read_text(encoding="utf-8")
    for field, name in (("power_source", "POWER"), ("water_source", "WATER"), ("locality", "LOCALITY")):
        table = re.search(rf"^const {name} = \[(.*?)^\] as const;", source, re.M | re.S)[1]
        form = re.findall(r'key: "([^"]+)"', table)
        assert form == list(get_args(model.DetailsIn.model_fields[field].annotation)), field
        for choice in form:
            insert(connection, **{field: choice})
    fields = re.findall(r'^  "(\w+)",', source, re.M)
    assert {*fields, "power_source", "water_source", "locality"} >= set(model.DetailsIn.model_fields)


# ---------------------------------------------------------------------------------------------
# Sending.
# ---------------------------------------------------------------------------------------------


def test_a_stored_submission_holds_what_was_sent_and_nothing_about_the_computer(study, api, connection):
    study_before, list_before = snapshot(connection), api.get("/api/v1/screening/results").json()
    sent = [study_school(study), new_school()]
    for body in sent:
        response = api.post(URL, json=body, headers={"User-Agent": "Invented/1.0"})
        assert response.status_code == 201, response.text
        assert set(response.json()) == {"id", "received_at"}
        assert response.json()["id"] == body["id"]
        assert response.headers["cache-control"] == "no-store"
    first, second = stored(connection)
    common = {
        **DETAILS,
        "input_version": VERSION,
        "contributor_name": WHO["name"],
        "contributor_email": WHO["email"],
        "contributor_organisation": WHO["organisation"],
        "status": "new",
        "review_note": None,
        "reviewed_at": None,
    }
    identity = {"school_id": study.keys[WAITING], "school_name": WAITING}
    # The place is the record's own; the body has no field for it.
    place = {"province": "North", "district": "North Two"}
    for row, body, kind, who in (
        (first, sent[0], "study", {**identity, **place}),
        (
            second,
            sent[1],
            "new",
            {"school_id": None, "school_name": "Example Hill", "province": "North", "district": "Elsewhere"},
        ),
    ):
        received = row.pop("received_at")
        assert abs(time.time() - received.timestamp()) < 60
        assert row == {"id": uuid.UUID(body["id"]), "kind": kind, **who, **common}
    assert snapshot(connection) == study_before
    assert api.get("/api/v1/screening/results").json() == list_before


def test_the_same_submission_again_gets_the_same_answer_and_one_row(study, api, connection):
    body = study_school(study)
    first = api.post(URL, json=body)
    # The study moved on in the meantime; what was stored then is still the answer.
    connection.execute("update school_submissions set status = 'checking', review_note = 'Called the school'")
    again = api.post(URL, json=body)
    assert (first.status_code, again.status_code) == (201, 201)
    assert again.json() == first.json()
    assert len(stored(connection)) == 1


@pytest.mark.parametrize("change", ["details", "contributor", "kind"])
def test_an_id_used_for_something_else_is_refused_and_the_first_row_stays(study, api, connection, change):
    body = study_school(study)
    api.post(URL, json=body)
    before = stored(connection)
    other = {
        "details": {**body, "details": {**DETAILS, "teachers": 13}},
        "contributor": {**body, "contributor": {**WHO, "name": "Someone Else"}},
        "kind": new_school(id=body["id"]),
    }[change]
    response = api.post(URL, json=other)
    assert (response.status_code, code(response)) == (409, "submission_id_reused")
    assert stored(connection) == before


@pytest.mark.parametrize(
    ("name", "expected"), [(LISTED, "school_in_list"), ("Interval No Air", "school_in_list")]
)
def test_a_school_the_study_cannot_take_is_refused(study, api, connection, name, expected):
    response = api.post(URL, json=study_school(study, name))
    assert (response.status_code, code(response)) == (409, expected)
    for body, answer in (
        (study_school(study, school_id="PNG-SEC-0000"), "school_not_in_study"),
        (study_school(study, input_version="deleted-version"), "input_version_gone"),
        (new_school(input_version="deleted-version"), "input_version_gone"),
    ):
        response = api.post(URL, json=body)
        assert (response.status_code, code(response)) == (409, answer)
    # A body cannot say what a study school is called.
    response = api.post(URL, json={**study_school(study), "school_name": "Another"})
    assert (response.status_code, code(response)) == (422, "submission_invalid")
    assert stored(connection) == []


def test_sql_and_formulas_are_stored_as_the_text_they_are(study, api, connection):
    nasty = "Robert'); drop table school_submissions;--"
    body = new_school(
        school_name=nasty,
        province='=HYPERLINK("http://example.org","x")',
        district="+1-1",
        contributor={"name": "@SUM(1,2)", "email": "'or'1'='1@example.org", "organisation": "%s {0} $1 \\"},
    )
    assert api.post(URL, json=body).status_code == 201
    (row,) = stored(connection)
    assert (row["school_name"], row["province"], row["district"]) == (nasty, body["province"], "+1-1")
    assert [row[f"contributor_{k}"] for k in ("name", "email", "organisation")] == list(
        body["contributor"].values()
    )


# ---------------------------------------------------------------------------------------------
# What is refused, and what a refusal says.
# ---------------------------------------------------------------------------------------------


def changed(path: str, value) -> dict:
    body = new_school()
    *parents, last = path.split(".")
    part = body
    for name in parents:
        part = part[name]
    part[last] = value
    return body


REFUSED = [
    ("id", "not-a-uuid", "id"),
    ("kind", "other", None),
    ("details.teachers", 0, "teachers"),
    ("details.teachers", 10_000, "teachers"),
    ("details.teachers", "12", "teachers"),
    ("details.teachers", 12.0, "teachers"),
    ("details.teachers", True, "teachers"),
    ("details.teachers", None, "teachers"),
    ("details.libraries", -1, "libraries"),
    ("details.permanent_classrooms", 9, "details"),
    ("details.power_source", "Generator", "power_source"),
    ("details.rank", 1, "details"),
    ("contributor.name", "  ", "name"),
    ("contributor.name", " Zelda", "name"),
    ("contributor.name", "Zelda\r\nBcc: x", "name"),
    ("contributor.organisation", "Office\u2029x", "organisation"),
    ("contributor.email", "zelda.quill.example.org", "email"),
    ("contributor.phone", "123", "contributor"),
    ("school_name", "", "school_name"),
    ("district", "x" * 121, "district"),
    ("status", "accepted", None),
    ("received_at", "2020-01-01T00:00:00Z", None),
]


@pytest.mark.parametrize(("path", "value", "field"), REFUSED, ids=lambda v: str(v)[:24])
def test_the_api_refuses_what_the_form_refuses_and_names_only_the_field(
    study, api, connection, path, value, field
):
    response = api.post(URL, json=changed(path, value))
    assert (response.status_code, code(response)) == (422, "submission_invalid")
    issues = response.json()["error"]["details"]["issues"]
    assert [issue["field"] for issue in issues] == [field]
    assert all(set(issue) == {"field", "problem"} for issue in issues)
    assert stored(connection) == []


@pytest.mark.parametrize(
    ("body", "headers", "status", "expected"),
    [
        (b"{" + b" " * 8192, {}, 413, "body_too_large"),
        (b"[" * 8000, {}, 422, "submission_invalid"),
        (b"", {}, 422, "submission_invalid"),
        (b"not json", {}, 422, "submission_invalid"),
        (b"\xff\xfe\x00", {}, 422, "submission_invalid"),
        (b'{"kind":"new"}, "x": 1', {}, 422, "submission_invalid"),
        (b"{}", {"Content-Type": "text/plain"}, 415, "not_json"),
        (b"a=1", {"Content-Type": "application/x-www-form-urlencoded"}, 415, "not_json"),
    ],
    ids=["large", "deep", "empty", "words", "bytes", "two documents", "plain text", "a form"],
)
def test_a_body_that_is_too_large_or_not_json_is_refused_before_it_is_parsed(
    study, api, connection, body, headers, status, expected
):
    response = api.post(URL, content=body, headers={"Content-Type": "application/json", **headers})
    assert (response.status_code, code(response)) == (status, expected)

    # The same without a declared length, in pieces, as a client that hides it would send it.
    def pieces():
        yield from (body[i : i + 1000] for i in range(0, len(body), 1000))

    response = api.post(URL, content=pieces(), headers={"Content-Type": "application/json", **headers})
    assert response.status_code == status
    assert stored(connection) == []


def test_no_personal_detail_reaches_a_log_or_an_error(study, api, connection, caplog, capsys):
    caplog.set_level(logging.DEBUG)
    answers = []
    for path, value, _field in REFUSED:
        body = changed(path, value)
        # The sender's own details also as an unknown field's name, and in the refused value itself.
        answers.append(api.post(URL, json={**body, WHO["email"]: WHO["name"]}))
    answers.append(api.post(URL, json=changed("contributor.email", f"{WHO['name']} no address")))
    good = new_school()
    answers.append(api.post(URL, json=good))
    answers.append(api.post(URL, json={**good, "details": {**DETAILS, "teachers": 1}}))
    # A row the table refuses though the API let it through: the database's own message would quote all of it.
    connection.execute("alter table school_submissions add constraint odd check (teachers <> 12) not valid")
    refused = api.post(URL, json=new_school())
    assert (refused.status_code, code(refused)) == (503, "dependency_error")
    assert refused.json()["error"]["details"] == {"type": "CheckViolation"}
    answers.append(refused)
    out = capsys.readouterr()
    said = "\n".join(
        [*(a.text for a in answers), caplog.text, *(r.getMessage() for r in caplog.records), out.out, out.err]
    )
    assert URL in said  # the request lines are there
    for secret in (*WHO.values(), "zelda", "quill", "Example Hill"):
        assert secret.lower() not in said.lower(), secret


# ---------------------------------------------------------------------------------------------
# The caps, the switch and who may send.
# ---------------------------------------------------------------------------------------------


def caps(monkeypatch, per_email: int, per_day: int) -> None:
    monkeypatch.setenv("SUBMISSIONS_MAX_PER_EMAIL_PER_HOUR", str(per_email))
    monkeypatch.setenv("SUBMISSIONS_MAX_PER_DAY", str(per_day))
    get_settings.cache_clear()


def test_one_address_is_capped_by_the_hour_whatever_its_case(study, api, connection, monkeypatch):
    assert (get_settings().submissions_max_per_email_per_hour, get_settings().submissions_max_per_day) == (
        20,
        300,
    )
    caps(monkeypatch, 2, 300)
    first = new_school()
    assert api.post(URL, json=first).status_code == 201
    assert api.post(URL, json=new_school()).status_code == 201
    shouted = new_school(contributor={**WHO, "email": WHO["email"].upper()})
    over = api.post(URL, json=shouted)
    assert (over.status_code, code(over)) == (429, "submission_limit_reached")
    # Someone else can still send, and so can a retry of what is already stored.
    assert (
        api.post(URL, json=new_school(contributor={**WHO, "email": "other@example.org"})).status_code == 201
    )
    assert api.post(URL, json=first).status_code == 201
    connection.execute("update school_submissions set received_at = received_at - interval '61 minutes'")
    assert api.post(URL, json=shouted).status_code == 201


def test_everyone_together_is_capped_by_the_day(study, api, connection, monkeypatch):
    caps(monkeypatch, 20, 3)
    bodies = [new_school(contributor={**WHO, "email": f"person{i}@example.org"}) for i in range(4)]
    assert [api.post(URL, json=b).status_code for b in bodies] == [201, 201, 201, 429]
    connection.execute("update school_submissions set received_at = received_at - interval '23 hours'")
    assert api.post(URL, json=bodies[3]).status_code == 429
    connection.execute("update school_submissions set received_at = received_at - interval '61 minutes'")
    assert api.post(URL, json=bodies[3]).status_code == 201


@pytest.mark.parametrize("which", ["email", "day"])
def test_requests_at_once_cannot_pass_a_cap(study, api, connection, monkeypatch, which):
    caps(monkeypatch, *((5, 300) if which == "email" else (300, 5)))
    with ThreadPoolExecutor(16) as pool:
        answers = list(pool.map(lambda _: api.post(URL, json=new_school()).status_code, range(24)))
    assert (answers.count(201), answers.count(429)) == (5, 19)
    assert len(stored(connection)) == 5


def test_one_id_sent_many_times_at_once_is_stored_once(study, api, connection):
    body = new_school()
    with ThreadPoolExecutor(12) as pool:
        answers = list(pool.map(lambda _: api.post(URL, json=body), range(12)))
    assert {a.status_code for a in answers} == {201}
    assert len({a.text for a in answers}) == 1
    assert len(stored(connection)) == 1


def test_submissions_are_off_until_the_operator_turns_them_on(api, connection, monkeypatch):
    load_synthetic(connection)
    off = api.post(URL, json=new_school())
    assert (off.status_code, code(off)) == (503, "submissions_off")
    # The reads do not depend on it.
    assert api.get("/api/v1/screening/rules").status_code == 200
    monkeypatch.setenv("SUBMISSIONS_ENABLED", "true")
    get_settings.cache_clear()
    assert api.post(URL, json=new_school()).status_code == 201
    monkeypatch.setenv("SUBMISSIONS_ENABLED", "false")
    get_settings.cache_clear()
    assert code(api.post(URL, json=new_school())) == "submissions_off"
    assert len(stored(connection)) == 1


def test_without_the_table_nothing_is_said_to_be_stored(study, api, connection, caplog):
    connection.execute("drop table school_submissions")
    response = api.post(URL, json=new_school())
    assert (response.status_code, code(response)) == (503, "dependency_error")
    assert WHO["email"] not in response.text + caplog.text
    assert api.get("/api/v1/screening/rules").status_code == 200


def test_with_sign_in_on_only_an_allowed_account_can_send(study, api, connection, monkeypatch):
    secret = "test-secret-with-sufficient-length"
    monkeypatch.setenv("AUTH_REQUIRED", "true")
    monkeypatch.setenv("SUPABASE_JWT_SECRET", secret)
    monkeypatch.setenv("AUTH_ALLOWED_EMAIL_DOMAINS", "adb.org")
    get_settings.cache_clear()
    now = int(time.time())

    def bearer(email):
        claims = {
            "sub": "user-1",
            "email": email,
            "aud": "authenticated",
            "iss": "https://example.supabase.co/auth/v1",
            "iat": now,
            "exp": now + 300,
        }
        return {"Authorization": f"Bearer {jwt.encode(claims, secret, algorithm='HS256')}"}

    assert api.post(URL, json=new_school()).status_code == 401
    assert api.post(URL, json=new_school(), headers=bearer("someone@example.org")).status_code == 403
    # Refused before the body is looked at, so a stranger learns nothing about it.
    assert api.post(URL, content=b"x" * 9000).status_code == 401
    assert stored(connection) == []
    assert api.post(URL, json=new_school(), headers=bearer("analyst@adb.org")).status_code == 201


def test_no_other_method_and_no_other_site_reaches_submissions(study, api):
    body = new_school()
    api.post(URL, json=body)
    for method in ("GET", "PUT", "PATCH", "DELETE"):
        assert api.request(method, URL).status_code == 405, method
        assert api.request(method, f"{URL}/{body['id']}").status_code == 404, method
    routes = {
        (method, path)
        for path, entry in api.get("/openapi.json").json()["paths"].items()
        for method in entry
        if method != "get"
    }
    assert routes == {("post", URL)}
    preflight = api.options(
        URL,
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert preflight.status_code == 400


# ---------------------------------------------------------------------------------------------
# The web tests' mock.
# ---------------------------------------------------------------------------------------------


def test_the_mocks_answers_are_the_apis_own(study, api, connection, monkeypatch):
    """``apps/web/e2e/fixtures/submissions.json``: two bodies the web app makes (its unit test holds it to them) and the
    API's answer to each kind of request. ``UPDATE_FIXTURES=1`` writes the answers again."""
    saved = json.loads(FIXTURE.read_text(encoding="utf-8"))
    study_body, new_body = deepcopy(saved["requests"]["study"]), deepcopy(saved["requests"]["new"])
    study_body |= {"school_id": study.keys[WAITING], "input_version": VERSION}
    new_body["input_version"] = VERSION

    def answer(response) -> dict:
        body = response.json()
        if "received_at" in body:
            body = {"id": "<id>", "received_at": "2026-12-08T09:30:00Z"}
        return {"status": response.status_code, "body": body}

    now = {"stored": answer(api.post(URL, json=study_body))}
    assert answer(api.post(URL, json=new_body)) == now["stored"]
    wrong = {**new_body, "id": str(uuid.uuid4()), "details": {**new_body["details"], "teachers": 0}}
    now["invalid"] = answer(api.post(URL, json=wrong))
    now["id_reused"] = answer(api.post(URL, json={**new_body, "district": "Another"}))
    now["in_list"] = answer(api.post(URL, json=study_school(study, LISTED)))
    now["version_gone"] = answer(api.post(URL, json=new_school(input_version="gone")))
    caps(monkeypatch, 0, 0)
    now["limit"] = answer(api.post(URL, json=new_school()))
    monkeypatch.setenv("SUBMISSIONS_ENABLED", "false")
    get_settings.cache_clear()
    now["off"] = answer(api.post(URL, json=new_school()))
    if os.environ.get("UPDATE_FIXTURES"):
        FIXTURE.write_text(json.dumps({**saved, "answers": now}, indent=2) + "\n", encoding="utf-8")
        saved["answers"] = now
    assert saved["answers"] == now
