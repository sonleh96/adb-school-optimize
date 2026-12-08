"""The body of ``POST /api/v1/submissions``: a study school's missing details or a new school, and who sends it.

The limits are those of the web form (``apps/web/lib/your-schools/limits.ts``) and of the table
(``infra/sql/012_school_submissions.sql``). Lengths count code points in all three.
"""

from __future__ import annotations

import datetime as dt
import re
import unicodedata
import uuid
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    TypeAdapter,
    model_validator,
)
from pydantic_core import PydanticCustomError

COUNT_MAX = 9999
SCHOOL_TEXT_MAX = 120
VERSION_MAX = 100
NAME_MAX = 100
EMAIL_MAX = 254
ORGANISATION_MAX = 120

# Control characters, the line and paragraph separators, and half characters, which no database text can hold.
REFUSED_CATEGORIES = frozenset({"Cc", "Zl", "Zp", "Cs"})
EMAIL = re.compile(r"[^\s@]+@[^\s@]*\.[^\s@]*")


def _one_clean_line(value: str) -> str:
    if any(unicodedata.category(ch) in REFUSED_CATEGORIES for ch in value):
        raise PydanticCustomError("control_characters", "must be one line of ordinary characters")
    if not value.strip():
        raise PydanticCustomError("blank", "must not be blank")
    if value != value.strip():
        raise PydanticCustomError("untrimmed", "must not start or end with a space")
    return value


def _email(value: str) -> str:
    if not EMAIL.fullmatch(value):
        raise PydanticCustomError("email", "must be an email address")
    return value


def _text(limit: int):
    return Annotated[str, StringConstraints(max_length=limit), AfterValidator(_one_clean_line)]


Count = Annotated[int, Field(ge=0, le=COUNT_MAX)]
CountAboveZero = Annotated[int, Field(ge=1, le=COUNT_MAX)]
SchoolText = _text(SCHOOL_TEXT_MAX)


class _Body(BaseModel):
    """Nothing is coerced and nothing unknown is let through."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class DetailsIn(_Body):
    """The 13 details school need is worked out from."""

    total_classrooms: CountAboveZero
    permanent_classrooms: Count
    teachers: CountAboveZero
    teacher_houses: Count
    libraries: Count
    workshops: Count
    practical_skills_buildings: Count
    home_economics_buildings: Count
    computer_labs: Count
    specialized_classrooms: Count
    power_source: Literal["generator", "solar", "hydro", "grid"]
    water_source: Literal["surface", "tank", "piped"]
    locality: Literal[
        "highly accessible",
        "accessible",
        "moderately accessible",
        "remote",
        "very remote",
        "extremely remote",
    ]

    @model_validator(mode="after")
    def permanent_within_total(self) -> DetailsIn:
        if self.permanent_classrooms > self.total_classrooms:
            raise PydanticCustomError("permanent_over_total", "more permanent classrooms than classrooms")
        return self


class ContributorIn(_Body):
    name: _text(NAME_MAX)
    email: Annotated[_text(EMAIL_MAX), AfterValidator(_email)]
    organisation: _text(ORGANISATION_MAX)


class _Submission(_Body):
    id: uuid.UUID
    input_version: _text(VERSION_MAX)
    details: DetailsIn
    contributor: ContributorIn


class StudySubmissionIn(_Submission):
    """The school's name and place are the stored record's, so the body cannot give them."""

    kind: Literal["study"]
    school_id: Annotated[str, StringConstraints(pattern=r"^PNG-SEC-[0-9]{4}$")]


class NewSubmissionIn(_Submission):
    kind: Literal["new"]
    school_name: SchoolText
    province: SchoolText
    district: SchoolText


# Either kind, told apart by ``kind``.
SUBMISSION: TypeAdapter[StudySubmissionIn | NewSubmissionIn] = TypeAdapter(
    Annotated[StudySubmissionIn | NewSubmissionIn, Field(discriminator="kind")]
)


class SubmissionOut(BaseModel):
    """All the API ever says about a submission."""

    id: uuid.UUID
    received_at: dt.datetime
