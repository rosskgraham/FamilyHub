"""Repeating To-dos' rules (#119): RFC 5545 RRULEs, read with python-dateutil, in the presets' shapes only, so
every rule can be shown in words ("Every 2 weeks on Monday"):

    FREQ=DAILY                          every day
    FREQ=WEEKLY;BYDAY=MO,TH             every week on chosen days
    FREQ=WEEKLY;INTERVAL=2;BYDAY=MO     every 2 weeks, on chosen days
    FREQ=MONTHLY;BYMONTHDAY=31          every month on a date (a month without it is skipped: RFC 5545)
    FREQ=MONTHLY;BYDAY=1MO              every month on a weekday: the first to fourth, or -1 for the last
    FREQ=YEARLY                         every year, on the due date's day

A rule is kept in one spelling: keys in that order, days Monday first. A repeat counts from the To-do's due
date, which a repeating To-do must have. After a tick or a skip, the next due date is the first in the rule
after the current one that isn't before the Household's today, so missed days don't pile up.
"""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from dateutil.rrule import rrulestr

# The Household's time zone (docs/requirements.md: UK time). Due dates are its local dates.
HOUSEHOLD_TIME_ZONE = ZoneInfo("Europe/London")

DAYS = ("MO", "TU", "WE", "TH", "FR", "SA", "SU")
# Which weekday of the month: the first to fourth, or the last.
POSITIONS = ("1", "2", "3", "4", "-1")


def household_today(now: datetime) -> date:
    return now.astimezone(HOUSEHOLD_TIME_ZONE).date()


def canonical(rule: str) -> str:
    """The rule in its one spelling, or ValueError if it isn't one of the presets' shapes."""
    parts: dict[str, str] = {}
    for part in rule.split(";"):
        key, equals, value = part.partition("=")
        if not equals or not value or key in parts:
            raise ValueError("a repeat is one of the presets' RRULEs")
        parts[key] = value
    freq = parts.pop("FREQ", None)
    if freq in ("DAILY", "YEARLY") and not parts:
        return f"FREQ={freq}"
    if freq == "WEEKLY":
        interval = parts.pop("INTERVAL", None)
        days = _days(parts.pop("BYDAY", ""))
        if not parts and interval in (None, "2") and days:
            return "FREQ=WEEKLY;" + (f"INTERVAL={interval};" if interval else "") + f"BYDAY={','.join(days)}"
    if freq == "MONTHLY" and len(parts) == 1:
        if (day := parts.get("BYMONTHDAY")) is not None and day.isdigit() and 1 <= int(day) <= 31:
            return f"FREQ=MONTHLY;BYMONTHDAY={int(day)}"
        if (weekday := parts.get("BYDAY")) is not None:
            position, day = weekday[:-2].removeprefix("+"), weekday[-2:]
            if position in POSITIONS and day in DAYS:
                return f"FREQ=MONTHLY;BYDAY={position}{day}"
    raise ValueError("a repeat is one of the presets' RRULEs")


def _days(text: str) -> list[str]:
    """Plain days, Monday first, or none if any is repeated or isn't a day."""
    days = text.split(",")
    if len(set(days)) != len(days) or not all(day in DAYS for day in days):
        return []
    return sorted(days, key=DAYS.index)


def next_due(rule: str, due: str, today: date) -> str:
    """The due date after due: the first in the rule after it that isn't before today."""
    current = date.fromisoformat(due)
    dates = rrulestr(rule, dtstart=datetime.combine(current, datetime.min.time()))
    after = max(current, today - timedelta(days=1))
    found = dates.after(datetime.combine(after, datetime.min.time()))
    # Every preset has dates without end: a 31st comes round in time, as does a 29 February.
    assert found is not None
    return found.date().isoformat()
