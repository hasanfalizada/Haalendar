"""The texts the server writes itself — e-mails and reminder pushes — in the language of the user's profile.

+++===+++ 2026-12-05 12:00 +04 — Hasan Alizada — HAAL-232 (D-147). The interface languages of the owner's choice
(2026-12-05): the web app translates its own screens (frontend/src/i18n); the server translates only what it sends
on its own. One flat JSON catalog per language beside this module (`en.json` is the source), values are
`str.format` templates with named fields. Adding a language: add it to `Language`, add `<code>.json` with every key
of `en.json` (tests/test_texts.py checks the keys and the fields), add it to the contract's `Locale` and to the web
app's list (frontend/src/i18n/languages.ts).
"""

from __future__ import annotations

import json
from datetime import date, time
from functools import cache
from pathlib import Path
from typing import Literal, get_args

Language = Literal["en", "ru", "az", "tr"]
LANGUAGES: tuple[str, ...] = get_args(Language)
DEFAULT: Language = "en"
CATALOGS = Path(__file__).parent


def language_of(value: str | None) -> str:
    """A supported language; anything else (an old or unknown value) falls back to English."""
    return value if value in LANGUAGES else DEFAULT


@cache
def catalog(language: str) -> dict[str, str]:
    data: dict[str, str] = json.loads((CATALOGS / f"{language}.json").read_text(encoding="utf-8"))
    return data


def text(language: str | None, key: str, **fields: object) -> str:
    """The text `key` in `language` with its fields filled in; a key missing there is taken from English."""
    template = catalog(language_of(language)).get(key) or catalog(DEFAULT)[key]
    return template.format(**fields)


def short_day(language: str | None, day: date) -> str:
    """ "Mon, Dec 7" in the language: the names come from the catalog (no locale data on the server)."""
    weekdays = text(language, "date.weekdays_short").split()
    months = text(language, "date.months_short").split()
    return text(
        language, "date.short_day", weekday=weekdays[day.weekday()], month=months[day.month - 1], day=day.day
    )


def clock(language: str | None, value: time, twelve_hours: bool) -> str:
    """ "14:05", or "2:05 PM" for a profile that chose twelve hours."""
    if not twelve_hours:
        return value.strftime("%H:%M")
    half = text(language, "clock.am" if value.hour < 12 else "clock.pm")
    return text(language, "clock.twelve", hour=value.hour % 12 or 12, minute=f"{value.minute:02d}", half=half)
