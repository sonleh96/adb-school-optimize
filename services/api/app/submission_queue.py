"""How many submissions the API works on at once, and how many more may wait.

Anyone can send submissions, so a flood of them must not slow the reads. A submission can wait on the database, and one
that waits there holds a connection of the pool and a thread that reads need too. So only ``AT_ONCE`` get that far, in
threads of their own. The next ``WAITING_MAX`` wait here, where they hold neither, for at most ``WAIT_SECONDS``. Every
other one is refused at once, so a flood cannot pile up in memory.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import TypeVar

import anyio
from anyio import to_thread

from .errors import ApiError

AT_ONCE = 2
WAITING_MAX = 20
WAIT_SECONDS = 5

T = TypeVar("T")


def _busy() -> ApiError:
    return ApiError("Too many submissions at once.", status_code=503, code="submissions_busy")


class SubmissionQueue:
    """One for each running app, made as it starts."""

    def __init__(self) -> None:
        self._turns = anyio.Semaphore(AT_ONCE)
        self._threads = anyio.CapacityLimiter(AT_ONCE)

    async def run(self, work: Callable[..., T], *args: object) -> T:
        if self._turns.statistics().tasks_waiting >= WAITING_MAX:
            raise _busy()
        try:
            with anyio.fail_after(WAIT_SECONDS):
                await self._turns.acquire()
        except TimeoutError:
            raise _busy() from None
        try:
            return await to_thread.run_sync(work, *args, limiter=self._threads)
        finally:
            self._turns.release()
