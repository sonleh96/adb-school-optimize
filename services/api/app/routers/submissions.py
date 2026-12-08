"""``POST /api/v1/submissions``: a reader sends the research team a school. The API's only route that writes.

The body holds someone's name and email, so it never goes through the shared error handlers, which answer with the value
that was refused: it is read, bounded and parsed here, and a refusal names fields, never what they held.
Nothing reads, lists, changes or deletes a submission over HTTP.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response
from pydantic import ValidationError
from starlette.requests import ClientDisconnect

from ..errors import ApiError
from ..models.submissions import (
    SUBMISSION,
    ContributorIn,
    DetailsIn,
    NewSubmissionIn,
    StudySubmissionIn,
    SubmissionOut,
)
from ..settings import Settings, get_settings
from ..submission_store import store_submission

router = APIRouter(prefix="/api/v1/submissions", tags=["submissions"])

# The longest body the model can let through is under 6 KB, with every character four bytes long.
BODY_MAX = 8 * 1024

# The only names a refusal may repeat: the model's own. Any other came from the sender.
FIELD_NAMES = frozenset(
    name
    for model in (StudySubmissionIn, NewSubmissionIn, DetailsIn, ContributorIn)
    for name in model.model_fields
)


async def _bounded_body(request: Request) -> bytes:
    """The body, refused as soon as it is known to be too long, before any of it is parsed."""
    too_large = ApiError("The body is too large.", status_code=413, code="body_too_large")
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > BODY_MAX:
        raise too_large
    body = bytearray()
    try:
        async for chunk in request.stream():
            body += chunk
            if len(body) > BODY_MAX:
                raise too_large
    except ClientDisconnect:
        # No one is left to read this. It keeps a hang-up from being logged as a fault of the API.
        raise ApiError("The client went away.", status_code=400, code="client_gone") from None
    return bytes(body)


def _parse(body: bytes) -> StudySubmissionIn | NewSubmissionIn:
    try:
        return SUBMISSION.validate_json(body)
    except ValidationError as error:
        issues = [
            {
                "field": next((str(part) for part in reversed(issue["loc"]) if part in FIELD_NAMES), None),
                "problem": issue["type"],
            }
            for issue in error.errors(include_input=False, include_context=False, include_url=False)
        ]
    raise ApiError(
        "The submission was not accepted.",
        status_code=422,
        code="submission_invalid",
        details={"issues": issues},
    )


@router.post(
    "",
    status_code=201,
    response_model=SubmissionOut,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/json": {
                    "schema": {
                        "oneOf": [
                            StudySubmissionIn.model_json_schema(),
                            NewSubmissionIn.model_json_schema(),
                        ]
                    }
                }
            },
        }
    },
)
async def submit(
    request: Request,
    response: Response,
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> SubmissionOut:
    if not settings.submissions_enabled:
        raise ApiError("Submissions are off.", status_code=503, code="submissions_off")
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise ApiError("Send JSON.", status_code=415, code="not_json")
    submission = _parse(await _bounded_body(request))
    received_at = await request.app.state.submission_queue.run(store_submission, submission, settings)
    return SubmissionOut(id=submission.id, received_at=received_at)
