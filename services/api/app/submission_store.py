"""Stores one submission: the only statement in the API that writes.

One short transaction: take the lock, answer a repeat, check the school, check the caps, insert.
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
from .models.submissions import NewSubmissionIn, StudySubmissionIn
from .screening_queries import current_runs
from .settings import Settings

Submission = StudySubmissionIn | NewSubmissionIn

# One lock for every insert, so that two requests at once cannot both take the last place under a cap, and the same id
# sent twice at once is stored once. It is held only for the few statements below.
SUBMISSION_LOCK = 0x5EBD_0012
# The rule whose list the web app shows. A school this rule puts in order has nothing to send.
LIST_RULE_ID = "additive_no_u"


def _limit_reached() -> ApiError:
    # One answer for both caps, so that it says nothing about who else has sent something.
    return ApiError(
        "No more submissions are taken for now.", status_code=429, code="submission_limit_reached"
    )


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

    def one_line(text: str | None) -> str | None:
        # The record keeps its source's spaces and line breaks; the copy for the team to read is one line.
        return " ".join((text or "").split()) or None

    return {
        "school_name": one_line(row["source_school_name"]),
        "province": one_line(row["province"]),
        "district": one_line(row["district"]),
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


def _store(connection: psycopg.Connection, submission: Submission, settings: Settings) -> dt.datetime:
    values = _sent_values(submission)
    with connection.transaction(), connection.cursor(row_factory=dict_row) as cursor:
        # A stuck lock or a slow server ends this request instead of holding a connection of the shared pool.
        cursor.execute("set local lock_timeout = '3s'")
        cursor.execute("set local statement_timeout = '5s'")
        cursor.execute("select pg_advisory_xact_lock(%s)", (SUBMISSION_LOCK,))

        cursor.execute("select * from school_submissions where id = %s", (submission.id,))
        stored = cursor.fetchone()
        if stored is not None:
            if all(stored[name] == value for name, value in values.items()):
                return stored["received_at"]
            raise ApiError(
                "This id was used for another submission.", status_code=409, code="submission_id_reused"
            )

        if isinstance(submission, StudySubmissionIn):
            values |= _study_school(cursor, submission)
        if store.get_input_version(connection, submission.input_version) is None:
            raise ApiError("The study's data has changed.", status_code=409, code="input_version_gone")

        # `clock_timestamp`, not `now()`: this transaction may have waited for the lock.
        cursor.execute(
            "select count(*) as today, count(*) filter ("
            "  where lower(contributor_email) = lower(%s)"
            "  and received_at > clock_timestamp() - interval '1 hour'"
            ") as from_one from school_submissions where received_at > clock_timestamp() - interval '24 hours'",
            (submission.contributor.email,),
        )
        counts = cursor.fetchone()
        if (
            counts["today"] >= settings.submissions_max_per_day
            or counts["from_one"] >= settings.submissions_max_per_email_per_hour
        ):
            raise _limit_reached()

        row = {"id": submission.id, **values}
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
