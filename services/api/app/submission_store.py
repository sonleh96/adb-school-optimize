"""Stores one submission: the only statement in the API that writes.

One short transaction: answer a repeat, check the caps and the school, then take the lock, look at the repeat and the
caps again, and insert. Only a submission that looks fit to store takes the lock.
No error raised here carries a value of the body. A database error's own text can quote the whole row, so it is dropped
and only its class is kept.
"""

from __future__ import annotations

import datetime as dt
from typing import Any

import psycopg
from psycopg import sql
from psycopg.rows import dict_row

from . import screening_store as store
from .db import get_db
from .errors import ApiError, DependencyError
from .models.submissions import (
    REFUSED_CHARACTER,
    SCHOOL_TEXT_MAX,
    VISIBLE_CHARACTER,
    NewSubmissionIn,
    StudySubmissionIn,
)
from .screening_queries import current_runs
from .settings import Settings

Submission = StudySubmissionIn | NewSubmissionIn

# One lock for every insert, so that two requests at once cannot both take the last place under a cap, and the same id
# sent twice at once is stored once. It is held only for the last few statements.
SUBMISSION_LOCK = 0x5EBD_0012
# The rule whose list the web app shows. A school this rule puts in order has nothing to send.
LIST_RULE_ID = "additive_no_u"


def _limit_reached() -> ApiError:
    # One answer for both caps. It still tells a stranger something: one who sends under someone's address until this
    # comes learns how many that address sent in the last hour, and uses up the rest of its hour. Nothing proves an
    # address is the sender's own, so a cap on each address cannot avoid that.
    return ApiError(
        "No more submissions are taken for now.", status_code=429, code="submission_limit_reached"
    )


def _as_the_table_takes_it(text: str | None) -> str | None:
    """A record's text made to pass the table's checks. The record keeps its source's spaces, line breaks and length;
    this copy is for the team to read beside the school's ID. A row the table refused would be written out in full,
    the sender's details with it, in the database's log."""
    line = " ".join(REFUSED_CHARACTER.sub(" ", text or "").split())[:SCHOOL_TEXT_MAX].strip()
    return line if VISIBLE_CHARACTER.search(line) else None


def _study_school(cursor: psycopg.Cursor, submission: StudySubmissionIn) -> dict[str, str | None]:
    """The name and place the served version holds for the school, if the list does not have it yet."""
    version = store.get_default_input_version(cursor.connection)
    run = current_runs(cursor.connection, version).get(LIST_RULE_ID) if version else None
    if run is None:
        raise ApiError("The study has no list now.", status_code=503, code="no_list")
    cursor.execute(
        "select i.source_school_name, i.province, i.district, r.cohort from school_crosswalk c "
        "join screening_inputs i on i.source_school_name_norm = c.school_name_norm and i.input_version = %s "
        "join screening_results r on r.run_id = %s and r.source_school_name = i.source_school_name "
        "where c.school_id = %s",
        (version, run.run_id, submission.school_id),
    )
    row = cursor.fetchone()
    if row is None:
        raise ApiError("The study has no such school now.", status_code=409, code="school_not_in_study")
    if row["cohort"] != "verification_queue":
        raise ApiError("The school is in the list now.", status_code=409, code="school_in_list")

    return {
        "school_name": _as_the_table_takes_it(row["source_school_name"]) or submission.school_id,
        "province": _as_the_table_takes_it(row["province"]),
        "district": _as_the_table_takes_it(row["district"]),
    }


def _sent_values(submission: Submission) -> dict[str, Any]:
    """The columns the body itself decides. Two bodies are the same submission when these are equal."""
    who = submission.contributor
    identity = (
        {"school_id": submission.school_id}
        if isinstance(submission, StudySubmissionIn)
        else {
            "school_id": None,
            "school_name": submission.school_name,
            "province": submission.province,
            "district": submission.district,
        }
    )
    return {
        "kind": submission.kind,
        **identity,
        **submission.details.model_dump(),
        "input_version": submission.input_version,
        "contributor_name": who.name,
        "contributor_email": who.email,
        "contributor_organisation": who.organisation,
    }


def _settled(
    cursor: psycopg.Cursor, submission: Submission, sent: dict[str, Any], settings: Settings
) -> dt.datetime | None:
    """When this submission was stored, if it was. Refuses its id used for another, and one over a cap."""
    # The caps are counted before the id is looked up. A twin of this submission that takes the last place between the
    # two statements is then found by the second, and this one gets its answer instead of a refusal.
    # `clock_timestamp`, not `now()`: this transaction may have waited for the lock.
    cursor.execute(
        "select count(*) as today, count(*) filter ("
        "  where lower(contributor_email) = lower(%s)"
        "  and received_at > clock_timestamp() - interval '1 hour'"
        ") as from_one from school_submissions where received_at > clock_timestamp() - interval '24 hours'",
        (submission.contributor.email,),
    )
    counts = cursor.fetchone()
    cursor.execute("select * from school_submissions where id = %s", (submission.id,))
    stored = cursor.fetchone()
    if stored is not None:
        if all(stored[name] == value for name, value in sent.items()):
            return stored["received_at"]
        raise ApiError(
            "This id was used for another submission.", status_code=409, code="submission_id_reused"
        )
    if (
        counts["today"] >= settings.submissions_max_per_day
        or counts["from_one"] >= settings.submissions_max_per_email_per_hour
    ):
        raise _limit_reached()
    return None


def _store(connection: psycopg.Connection, submission: Submission, settings: Settings) -> dt.datetime:
    sent = _sent_values(submission)
    with connection.transaction(), connection.cursor(row_factory=dict_row) as cursor:
        # The first two end a wait for the lock and a slow statement. Neither ends a transaction that sits idle, as one
        # does when its instance is frozen or cut off between two statements, and if it has the lock no one else can
        # send. After the third the server ends that session, which frees the lock.
        cursor.execute("set local lock_timeout = '3s'")
        cursor.execute("set local statement_timeout = '5s'")
        cursor.execute("set local idle_in_transaction_session_timeout = '5s'")

        # Without the lock, so that a repeat, or a flood over the cap, never waits for it.
        received_at = _settled(cursor, submission, sent, settings)
        if received_at is not None:
            return received_at
        row = {"id": submission.id, **sent}
        if isinstance(submission, StudySubmissionIn):
            row |= _study_school(cursor, submission)
        if store.get_input_version(connection, submission.input_version) is None:
            raise ApiError("The study's data has changed.", status_code=409, code="input_version_gone")

        # With it, the answer is exact: no other submission can be stored until this one is.
        cursor.execute("select pg_advisory_xact_lock(%s)", (SUBMISSION_LOCK,))
        received_at = _settled(cursor, submission, sent, settings)
        if received_at is not None:
            return received_at
        cursor.execute(
            sql.SQL("insert into school_submissions ({}) values ({}) returning received_at").format(
                sql.SQL(", ").join(map(sql.Identifier, row)), sql.SQL(", ").join(map(sql.Placeholder, row))
            ),
            row,
        )
        return cursor.fetchone()["received_at"]


def store_submission(submission: Submission, settings: Settings) -> dt.datetime:
    """When the submission was received: now, or the first time if it is a repeat."""
    try:
        with get_db(settings) as connection:
            return _store(connection, submission, settings)
    except (psycopg.Error, DependencyError) as error:
        cause = error.__cause__ if isinstance(error, DependencyError) and error.__cause__ else error
        kind = cause.__class__.__name__
    # Raised outside the handler, so the original error, whose text can quote the row, is not chained to it.
    raise DependencyError("The submission could not be stored.", details={"type": kind})
