"""The body of ``POST /api/v1/submissions``: a study school's missing details or a new school, and who sends it.

The limits are those of the web form (``apps/web/lib/your-schools/limits.ts``) and of the table
(``infra/sql/012_school_submissions.sql``). Lengths count code points in all three.
"""

from __future__ import annotations

import datetime as dt
import re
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

# Code points in hexadecimal, written the same way in ``limits.ts``; a test holds the two and the table together.
#
# Refused anywhere in a text: control characters, the line and paragraph separators, half characters, and the 12
# characters that change the direction of the text around them, which can make a name read as another.
REFUSED = "0000-001F 007F-009F 061C 200E-200F 2028-202E 2066-2069 D800-DFFF"
# Those that show nothing: spaces, the characters Unicode says to ignore when drawing, and the blank braille cell.
# A text needs one character that is not among them. The joiners are, so a name may hold them, as some scripts need.
UNSEEN = (
    "0000-0020 007F-00A0 00AD 034F 061C 115F-1160 1680 17B4-17B5 180B-180F 2000-200F 2028-202F 205F-206F 2800 3000 "
    "3164 FE00-FE0F FEFF FFA0 FFF0-FFFB 1BCA0-1BCA3 1D173-1D17A E0000-E0FFF"
)


def _characters(ranges: str, other: str = "") -> re.Pattern[str]:
    """One character of ``ranges``; with ``other="^"``, one that is not."""
    points = re.sub(r"[0-9A-F]+", lambda match: f"\\U{match[0]:0>8}", ranges)
    return re.compile(f"[{other}{points.replace(' ', '')}]")


REFUSED_CHARACTER = _characters(REFUSED)
VISIBLE_CHARACTER = _characters(UNSEEN, "^")
EMAIL = re.compile(r"[^\s@]+@[^\s@]*\.[^\s@]*")


def _one_clean_line(value: str) -> str:
    if REFUSED_CHARACTER.search(value):
        raise PydanticCustomError("control_characters", "must be one line of ordinary characters")
    if not VISIBLE_CHARACTER.search(value):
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
