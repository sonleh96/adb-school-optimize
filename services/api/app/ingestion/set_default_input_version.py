"""Make one stored input version the default the API serves when a request names none.

    python -m app.ingestion.set_default_input_version <input version>

Loading a version never changes the default; this command is the only way to move it.
It moves the flag in one transaction and prints ``default: <old> -> <new>``.
An unknown version exits with status 1 and changes nothing.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence

import psycopg

from .. import screening_store as store
from ..settings import get_settings


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Make one stored input version the API's default.")
    parser.add_argument("input_version", help="A stored version id, for example paper-2026-10-12.")
    args = parser.parse_args(argv)

    database_url = get_settings().database_url
    if not database_url:
        print("error: DATABASE_URL is not set", file=sys.stderr)
        return 2
    try:
        with psycopg.connect(database_url) as connection:
            old, new = store.set_default_input_version(connection, args.input_version)
    except store.UnknownInputVersion:
        print(
            f"error: no input version {args.input_version!r} is stored; the default is unchanged",
            file=sys.stderr,
        )
        return 1
    except psycopg.Error as error:
        print(f"error: database: {error}", file=sys.stderr)
        return 1
    print(f"default: {old or 'none'} -> {new}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
