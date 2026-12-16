"""Repeating To-dos (#119): the presets' rules, the next dates, and the operations on a repeating To-do,
through the API with test_lists' stand-in for Cosmos DB."""

from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from test_lists import START, Clock, FakeStore
from test_live import FakeLive
from test_sign_in import MEMBER_OID, SETTINGS, TENANT_KEY, FakeAccounts
from test_todos import add_todo, edit_todo, op, send, sent, todos

from familyhub_api.auth import TokenChecker
from familyhub_api.main import create_app
from familyhub_api.repeats import canonical, household_today, next_due

# START is Sunday 22 November 2026, 9am UTC, so the Household's today is the 22nd.
TODAY = "2026-11-22"


@pytest.fixture
def store() -> FakeStore:
    return FakeStore()


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def client(store: FakeStore, clock: Clock) -> TestClient:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    accounts = FakeAccounts({MEMBER_OID: "ross"})
    return TestClient(
        create_app(checker=checker, accounts=accounts, store=store, live=FakeLive(), clock=clock)
    )


def at_day(day: str, hour: int = 9) -> datetime:
    """A time on the Household's day, in winter, when UK time is UTC."""
    return datetime.fromisoformat(day).replace(hour=hour, tzinfo=UTC)


def repeating(text: str, due: str, repeat: str, todo_id: str | None = None) -> dict[str, Any]:
    return add_todo(text, due, todo_id) | {"repeat": repeat}


def tick(todo_id: str, **fields: Any) -> dict[str, Any]:
    return op("tick", todo_id) | fields


def the_todo(client: TestClient) -> dict[str, Any]:
    [todo] = todos(client)["todos"]
    return todo


# The presets.


@pytest.mark.parametrize(
    ("rule", "stored"),
    [
        ("FREQ=DAILY", "FREQ=DAILY"),
        ("FREQ=WEEKLY;BYDAY=MO", "FREQ=WEEKLY;BYDAY=MO"),
        ("FREQ=WEEKLY;BYDAY=FR,MO,WE", "FREQ=WEEKLY;BYDAY=MO,WE,FR"),
        ("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU", "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU"),
        ("BYDAY=SA,SU;INTERVAL=2;FREQ=WEEKLY", "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA,SU"),
        ("FREQ=MONTHLY;BYMONTHDAY=1", "FREQ=MONTHLY;BYMONTHDAY=1"),
        ("FREQ=MONTHLY;BYMONTHDAY=31", "FREQ=MONTHLY;BYMONTHDAY=31"),
        ("FREQ=MONTHLY;BYDAY=1MO", "FREQ=MONTHLY;BYDAY=1MO"),
        ("FREQ=MONTHLY;BYDAY=+4TH", "FREQ=MONTHLY;BYDAY=4TH"),
        ("FREQ=MONTHLY;BYDAY=-1FR", "FREQ=MONTHLY;BYDAY=-1FR"),
        ("FREQ=YEARLY", "FREQ=YEARLY"),
        # Every N days, weeks or months (#171).
        ("FREQ=DAILY;INTERVAL=60", "FREQ=DAILY;INTERVAL=60"),
        ("INTERVAL=2;FREQ=DAILY", "FREQ=DAILY;INTERVAL=2"),
        ("FREQ=DAILY;INTERVAL=365", "FREQ=DAILY;INTERVAL=365"),
        ("FREQ=WEEKLY;INTERVAL=3;BYDAY=MO", "FREQ=WEEKLY;INTERVAL=3;BYDAY=MO"),
        ("FREQ=WEEKLY;INTERVAL=52;BYDAY=TU,MO", "FREQ=WEEKLY;INTERVAL=52;BYDAY=MO,TU"),
        ("FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7", "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7"),
        ("BYMONTHDAY=28;INTERVAL=12;FREQ=MONTHLY", "FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=28"),
    ],
)
def test_each_preset_is_accepted_and_stored_as_its_rrule(
    client: TestClient,
    store: FakeStore,
    rule: str,
    stored: str,
) -> None:
    bins = repeating("Bins", "2026-11-30", rule)

    assert sent(client, bins)[0]["changed"] is True

    assert the_todo(client)["repeat"] == stored
    assert store.todos.read(f"todo-{bins['todo_id']}")["repeat"] == stored  # type: ignore[index]


@pytest.mark.parametrize(
    "rule",
    [
        "",
        "FREQ=HOURLY",
        "FREQ=WEEKLY",
        "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO",
        "FREQ=DAILY;INTERVAL=1",
        "FREQ=DAILY;INTERVAL=0",
        "FREQ=DAILY;INTERVAL=-2",
        "FREQ=DAILY;INTERVAL=02",
        "FREQ=DAILY;INTERVAL=+2",
        "FREQ=DAILY;INTERVAL=366",
        "FREQ=WEEKLY;INTERVAL=53;BYDAY=MO",
        "FREQ=WEEKLY;INTERVAL=3",
        "FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=7",
        "FREQ=MONTHLY;INTERVAL=13;BYMONTHDAY=7",
        "FREQ=MONTHLY;INTERVAL=2",
        # Every N months stops at the 28th (Ross, 16 Dec 2026): from the 31st, it would skip to August.
        "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=29",
        "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=31",
        "FREQ=MONTHLY;INTERVAL=2;BYDAY=1MO",
        "FREQ=YEARLY;INTERVAL=2",
        "FREQ=WEEKLY;BYDAY=MO,MO",
        "FREQ=WEEKLY;BYDAY=1MO",
        "FREQ=WEEKLY;BYDAY=XX",
        "FREQ=MONTHLY",
        "FREQ=MONTHLY;BYMONTHDAY=0",
        "FREQ=MONTHLY;BYMONTHDAY=32",
        "FREQ=MONTHLY;BYMONTHDAY=-1",
        "FREQ=MONTHLY;BYDAY=5MO",
        "FREQ=MONTHLY;BYDAY=MO",
        "FREQ=MONTHLY;BYDAY=1MO,3MO",
        "FREQ=MONTHLY;BYMONTHDAY=1;BYDAY=1MO",
        "FREQ=YEARLY;BYMONTH=3",
        "FREQ=DAILY;COUNT=3",
        "FREQ=DAILY;UNTIL=20270101",
        "FREQ=DAILY;FREQ=DAILY",
        "RRULE:FREQ=DAILY",
        "freq=daily",
        "FREQ=DAILY;",
    ],
)
def test_any_other_rrule_is_refused(client: TestClient, store: FakeStore, rule: str) -> None:
    assert send(client, repeating("Bins", "2026-11-30", rule)).status_code == 422
    assert send(client, edit_todo(str(uuid4()), repeat=rule)).status_code == 422
    assert store.todos.log() == []


def test_a_repeat_without_a_due_date_is_refused(client: TestClient, store: FakeStore) -> None:
    assert send(client, add_todo("Bins") | {"repeat": "FREQ=DAILY"}).status_code == 422
    assert send(client, add_todo("Bins") | {"due": None, "repeat": "FREQ=DAILY"}).status_code == 422
    assert send(client, edit_todo(str(uuid4()), due=None, repeat="FREQ=DAILY")).status_code == 422
    assert store.todos.log() == []


def test_adding_a_repeat_to_a_todo_with_no_due_date_changes_nothing_and_the_rest_of_the_batch_applies(
    client: TestClient,
) -> None:
    # Ross's decision (30 Nov 2026): what's stored decides it, so it isn't a 422, which would refuse a batch
    # queued offline on every retry.
    shed = add_todo("Shed")
    sent(client, shed)
    bins = add_todo("Bins")

    results = sent(client, edit_todo(shed["todo_id"], repeat="FREQ=DAILY"), bins)

    assert [r["changed"] for r in results] == [False, True]
    assert [(t["text"], t["repeat"]) for t in todos(client)["todos"]] == [("Shed", None), ("Bins", None)]
    # Given a date in the same batch, it's fine.
    sent(
        client, edit_todo(shed["todo_id"], due="2026-11-30"), edit_todo(shed["todo_id"], repeat="FREQ=DAILY")
    )
    assert todos(client)["todos"][-1]["repeat"] == "FREQ=DAILY"


def test_taking_the_due_date_off_a_repeating_todo_changes_nothing(client: TestClient) -> None:
    bins = repeating("Bins", "2026-11-30", "FREQ=DAILY")
    sent(client, bins)

    [result] = sent(client, edit_todo(bins["todo_id"], due=None))

    assert result["changed"] is False
    assert (the_todo(client)["due"], the_todo(client)["repeat"]) == ("2026-11-30", "FREQ=DAILY")
    # Ending the repeat in the same edit is fine.
    sent(client, edit_todo(bins["todo_id"], due=None, repeat=None))
    assert (the_todo(client)["due"], the_todo(client)["repeat"]) == (None, None)


# Ticking off, and the next date.


def test_ticking_off_a_weekly_todo_due_monday_moves_it_to_the_next_monday_and_records_mondays_occurrence(
    client: TestClient,
    store: FakeStore,
    clock: Clock,
) -> None:
    bins = repeating("Bins", "2026-11-23", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins)
    clock.now = at_day("2026-11-23")

    tick_it = tick(bins["todo_id"])
    assert sent(client, tick_it)[0]["changed"] is True

    todo = the_todo(client)
    assert (todo["due"], todo["ticked_off"], todo["done_occurrence"], todo["done_at"]) == (
        "2026-11-30",
        False,
        "2026-11-23",
        "2026-11-23T09:00:00Z",
    )
    logged = store.todos.read(f"op-{tick_it['id']}")
    assert logged is not None
    assert (logged["type"], logged["occurrence"], logged["changed"]) == ("tick", "2026-11-23", True)


@pytest.mark.parametrize(
    ("ticked", "moves_to", "why"),
    [
        ("2026-11-22", "2026-11-23", "today's was ticked, so tomorrow"),
        ("2026-11-19", "2026-11-22", "an earlier one was ticked, so today"),
    ],
)
def test_a_daily_todo_missed_for_three_days_moves_to_tomorrow_or_today_never_to_a_past_date(
    client: TestClient,
    ticked: str,
    moves_to: str,
    why: str,
) -> None:
    # Due on the 19th, missed on the 19th, 20th and 21st; it's the 22nd. Moving today's occurrence on first
    # is what makes today's the one ticked.
    bins = repeating("Bins", "2026-11-19", "FREQ=DAILY")
    sent(client, bins)
    if ticked == TODAY:
        sent(client, op("skip_occurrence", bins["todo_id"]))
        assert the_todo(client)["due"] == TODAY

    sent(client, tick(bins["todo_id"]))

    todo = the_todo(client)
    assert (todo["done_occurrence"], todo["due"]) == (ticked, moves_to), why


def test_a_todo_ticked_ahead_of_time_moves_to_the_occurrence_after(client: TestClient) -> None:
    bins = repeating("Bins", "2026-12-07", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins, tick(bins["todo_id"]))
    assert the_todo(client)["due"] == "2026-12-14"


@pytest.mark.parametrize(
    ("rule", "due", "after"),
    [
        # 1 Dec 2026 is a Tuesday, 1 Jan 2027 a Friday, 1 Feb 2027 a Monday.
        ("FREQ=MONTHLY;BYDAY=1MO", "2026-12-07", ["2027-01-04", "2027-02-01", "2027-03-01"]),
        # 31 Dec 2026 is a Thursday, so its last Friday is the 25th.
        ("FREQ=MONTHLY;BYDAY=-1FR", "2026-12-25", ["2027-01-29", "2027-02-26", "2027-03-26"]),
        # Months with no 31st have no occurrence, as RFC 5545 says.
        ("FREQ=MONTHLY;BYMONTHDAY=31", "2026-12-31", ["2027-01-31", "2027-03-31", "2027-05-31"]),
        ("FREQ=YEARLY", "2026-12-31", ["2027-12-31", "2028-12-31", "2029-12-31"]),
        ("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", "2026-12-28", ["2027-01-11", "2027-01-25", "2027-02-08"]),
        # Every N (#171), counted from the due date.
        ("FREQ=DAILY;INTERVAL=60", "2026-12-07", ["2027-02-05", "2027-04-06", "2027-06-05"]),
        ("FREQ=WEEKLY;INTERVAL=3;BYDAY=MO", "2026-12-07", ["2026-12-28", "2027-01-18", "2027-02-08"]),
        ("FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7", "2026-12-07", ["2027-02-07", "2027-04-07", "2027-06-07"]),
        ("FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=28", "2026-11-28", ["2027-02-28", "2027-05-28", "2027-08-28"]),
    ],
)
def test_monthly_and_yearly_rules_give_the_right_dates_across_short_months_and_the_year_end(
    rule: str, due: str, after: list[str]
) -> None:
    today = date(2026, 11, 22)
    dates = []
    for _ in after:
        due = next_due(rule, due, today)
        dates.append(due)
    assert dates == after


def test_every_60_days_ticked_late_moves_to_the_next_date_in_its_series_not_60_days_after_the_tick() -> None:
    # Ross's decision (16 Dec 2026, #171): it counts from the due date, as every repeat does.
    assert next_due("FREQ=DAILY;INTERVAL=60", "2027-02-05", date(2027, 2, 10)) == "2027-04-06"


def test_every_2_weeks_counts_from_the_due_date_when_it_isn_t_on_a_chosen_day() -> None:
    # Wednesday 25 November: the Monday after is in the same fortnight, so the next is 7 December.
    assert next_due("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", "2026-11-25", date(2026, 11, 22)) == "2026-12-07"


def test_the_households_today_is_uk_time() -> None:
    assert household_today(datetime(2026, 6, 30, 23, 30, tzinfo=UTC)) == date(2026, 7, 1)
    assert household_today(datetime(2026, 12, 31, 23, 30, tzinfo=UTC)) == date(2026, 12, 31)


def test_the_canonical_form_is_one_spelling_per_rule() -> None:
    assert canonical("BYDAY=SU,MO;FREQ=WEEKLY") == "FREQ=WEEKLY;BYDAY=MO,SU"
    with pytest.raises(ValueError):
        canonical("FREQ=SECONDLY")


def test_a_tick_naming_another_occurrence_changes_nothing(client: TestClient) -> None:
    # Two phones tick Monday's at once: the second doesn't tick next Monday's too.
    bins = repeating("Bins", "2026-11-23", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins)

    results = sent(
        client, tick(bins["todo_id"], occurrence="2026-11-23"), tick(bins["todo_id"], occurrence="2026-11-23")
    )

    assert [r["changed"] for r in results] == [True, False]
    assert the_todo(client)["due"] == "2026-11-30"


def test_unticking_within_10_minutes_puts_the_occurrence_back(
    client: TestClient,
    clock: Clock,
) -> None:
    bins = repeating("Bins", "2026-11-23", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins, tick(bins["todo_id"]))
    clock.now = START + timedelta(minutes=9)

    assert sent(client, op("untick", bins["todo_id"]))[0]["changed"] is True

    todo = the_todo(client)
    assert (todo["due"], todo["done_occurrence"], todo["done_at"]) == ("2026-11-23", None, None)


def test_unticking_after_10_minutes_changes_nothing(client: TestClient, clock: Clock) -> None:
    bins = repeating("Bins", "2026-11-23", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins, tick(bins["todo_id"]))
    clock.now = START + timedelta(minutes=11)

    assert sent(client, op("untick", bins["todo_id"]))[0]["changed"] is False
    assert the_todo(client)["due"] == "2026-11-30"


# Skip this one, Stop repeating, and editing.


def test_skip_occurrence_moves_to_the_next_date_without_recording_done(
    client: TestClient,
    store: FakeStore,
) -> None:
    bins = repeating("Bins", "2026-11-19", "FREQ=DAILY")
    skip = op("skip_occurrence", bins["todo_id"])
    sent(client, bins, skip)

    todo = the_todo(client)
    assert (todo["due"], todo["done_occurrence"], todo["done_at"], todo["ticked_off"]) == (
        TODAY,
        None,
        None,
        False,
    )
    logged = store.todos.read(f"op-{skip['id']}")
    assert logged is not None
    assert (logged["type"], logged["occurrence"]) == ("skip_occurrence", "2026-11-19")


def test_skipping_after_a_tick_can_t_be_unticked_back(client: TestClient) -> None:
    bins = repeating("Bins", "2026-11-23", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins, tick(bins["todo_id"]), op("skip_occurrence", bins["todo_id"]))

    assert the_todo(client)["done_occurrence"] is None
    assert sent(client, op("untick", bins["todo_id"]))[0]["changed"] is False
    assert the_todo(client)["due"] == "2026-12-07"


def test_skip_occurrence_and_stop_repeating_change_nothing_on_a_one_off(client: TestClient) -> None:
    shed = add_todo("Shed", "2026-11-30")
    results = sent(
        client, shed, op("skip_occurrence", shed["todo_id"]), op("stop_repeating", shed["todo_id"])
    )
    assert [r["changed"] for r in results] == [True, False, False]
    assert the_todo(client)["due"] == "2026-11-30"


def test_a_skip_naming_another_occurrence_changes_nothing(client: TestClient) -> None:
    bins = repeating("Bins", "2026-11-23", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins)
    skip = op("skip_occurrence", bins["todo_id"]) | {"occurrence": "2026-11-16"}
    assert sent(client, skip)[0]["changed"] is False


def test_stop_repeating_removes_the_todo(client: TestClient) -> None:
    bins = repeating("Bins", "2026-11-23", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins)

    assert sent(client, op("stop_repeating", bins["todo_id"]))[0]["changed"] is True

    [marker] = todos(client, after=1)["todos"]
    assert marker["removed"] is True
    assert todos(client)["todos"] == []


def test_editing_to_doesn_t_repeat_keeps_the_current_occurrence_as_a_one_off(
    client: TestClient,
) -> None:
    bins = repeating("Bins", "2026-11-23", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins)

    assert sent(client, edit_todo(bins["todo_id"], repeat=None))[0]["changed"] is True

    todo = the_todo(client)
    assert (todo["due"], todo["repeat"]) == ("2026-11-23", None)
    # Now a one-off: ticking it off ticks it, rather than moving it on.
    sent(client, tick(bins["todo_id"]))
    todo = the_todo(client)
    assert (todo["due"], todo["ticked_off"]) == ("2026-11-23", True)


def test_editing_a_one_off_with_a_due_date_to_add_a_repeat_makes_it_repeat_from_that_date(
    client: TestClient,
) -> None:
    shed = add_todo("Shed", "2026-11-25")
    sent(client, shed)

    assert sent(client, edit_todo(shed["todo_id"], repeat="FREQ=MONTHLY;BYMONTHDAY=25"))[0]["changed"] is True

    todo = the_todo(client)
    assert (todo["due"], todo["repeat"]) == ("2026-11-25", "FREQ=MONTHLY;BYMONTHDAY=25")
    sent(client, tick(shed["todo_id"]))
    assert the_todo(client)["due"] == "2026-12-25"


def test_a_ticked_off_one_off_given_a_repeat_counts_that_occurrence_done_and_moves_on(
    client: TestClient,
) -> None:
    shed = add_todo("Shed", "2026-11-22")
    sent(client, shed, tick(shed["todo_id"]), edit_todo(shed["todo_id"], repeat="FREQ=DAILY"))

    todo = the_todo(client)
    assert (todo["due"], todo["ticked_off"], todo["done_occurrence"], todo["done_at"]) == (
        "2026-11-23",
        False,
        "2026-11-22",
        "2026-11-22T09:00:00Z",
    )


def test_editing_the_repeat_or_the_date_keeps_the_rest(client: TestClient) -> None:
    bins = repeating("Bins", "2026-11-23", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins)

    sent(client, edit_todo(bins["todo_id"], repeat="FREQ=WEEKLY;BYDAY=TU", due="2026-11-24"))
    sent(client, edit_todo(bins["todo_id"], text="Put the bins out"))

    todo = the_todo(client)
    assert (todo["text"], todo["due"], todo["repeat"]) == (
        "Put the bins out",
        "2026-11-24",
        "FREQ=WEEKLY;BYDAY=TU",
    )
    [result] = sent(client, edit_todo(bins["todo_id"], repeat="FREQ=WEEKLY;BYDAY=TU"))
    assert result["changed"] is False


def test_removing_a_repeating_todo_removes_it(client: TestClient) -> None:
    bins = repeating("Bins", "2026-11-23", "FREQ=WEEKLY;BYDAY=MO")
    sent(client, bins, op("remove", bins["todo_id"]))
    assert todos(client)["todos"] == []


# The catch-up.


def test_the_catch_up_has_the_repeat_and_current_due_date_and_a_just_ticked_occurrence_for_10_minutes(
    client: TestClient,
    clock: Clock,
) -> None:
    bins = repeating("Bins", "2026-11-22", "FREQ=DAILY")
    sent(client, bins, tick(bins["todo_id"]))

    clock.now = START + timedelta(minutes=9)
    assert todos(client) == {
        "todos": [
            {
                "id": bins["todo_id"],
                "text": "Bins",
                "due": "2026-11-23",
                "repeat": "FREQ=DAILY",
                "ticked_off": False,
                "ticked_off_at": None,
                "done_occurrence": "2026-11-22",
                "done_at": "2026-11-22T09:00:00Z",
                "removed": False,
                "seq": 2,
            }
        ],
        "seq": 2,
    }
    assert todos(client, after=1)["todos"][0]["done_occurrence"] == "2026-11-22"

    clock.now = START + timedelta(minutes=11)
    [todo] = todos(client)["todos"]
    assert (todo["due"], todo["repeat"], todo["done_occurrence"], todo["done_at"]) == (
        "2026-11-23",
        "FREQ=DAILY",
        None,
        None,
    )


def test_a_todo_stored_before_repeats_reads_as_a_one_off(client: TestClient, store: FakeStore) -> None:
    shed = add_todo("Shed", "2026-11-30")
    sent(client, shed)
    key = f"todo-{shed['todo_id']}"
    old = {k: v for k, v in store.todos.docs[key].items() if k not in ("repeat", "doneOccurrence", "doneAt")}
    store.todos.docs[key] = old

    todo = the_todo(client)
    assert (todo["repeat"], todo["done_occurrence"], todo["done_at"]) == (None, None, None)
