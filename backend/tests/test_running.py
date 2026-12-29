"""Running: athletes, events and results (#215), through the API, with test_lists' stand-in for Cosmos DB.

Every name and mark here is made up."""

from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from test_lists import Clock, FakeStore
from test_live import FakeLive
from test_sign_in import MEMBER_OID, SETTINGS, STRANGER_OID, TENANT_KEY, FakeAccounts, hub_token, token

from familyhub_api.auth import TokenChecker
from familyhub_api.lists import Clash
from familyhub_api.main import create_app


@pytest.fixture
def store() -> FakeStore:
    return FakeStore()


@pytest.fixture
def live() -> FakeLive:
    return FakeLive()


@pytest.fixture
def client(store: FakeStore, live: FakeLive) -> TestClient:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    accounts = FakeAccounts({MEMBER_OID: "ross"})
    return TestClient(create_app(checker=checker, accounts=accounts, store=store, live=live, clock=Clock()))


def send(client: TestClient, *operations: dict[str, Any], bearer: str | None = None) -> Any:
    return client.post(
        "/running/operations",
        json={"operations": list(operations)},
        headers={"Authorization": f"Bearer {bearer or token()}"},
    )


def sent(client: TestClient, *operations: dict[str, Any]) -> list[dict[str, Any]]:
    response = send(client, *operations)
    assert response.status_code == 200, response.text
    return response.json()["results"]


def running(client: TestClient, after: int = 0, bearer: str | None = None) -> Any:
    response = client.get(
        "/running", params={"after": after}, headers={"Authorization": f"Bearer {bearer or token()}"}
    )
    assert response.status_code == 200, response.text
    return response.json()


def add_athlete(name: str = "Alex", member_id: str | None = None) -> dict[str, Any]:
    operation = {"id": str(uuid4()), "type": "add_athlete", "athlete_id": str(uuid4()), "name": name}
    return operation | ({"member_id": member_id} if member_id is not None else {})


def rename_athlete(athlete_id: str, name: str) -> dict[str, Any]:
    return {"id": str(uuid4()), "type": "rename_athlete", "athlete_id": athlete_id, "name": name}


def add_event(name: str = "100m", kind: str = "time", place: str = "outdoor", **more: Any) -> dict[str, Any]:
    return {
        "id": str(uuid4()),
        "type": "add_event",
        "event_id": str(uuid4()),
        "name": name,
        "kind": kind,
        "place": place,
    } | more


def add_result(
    athlete: dict[str, Any], event: dict[str, Any], mark: Any = 12.34, **more: Any
) -> dict[str, Any]:
    return {
        "id": str(uuid4()),
        "type": "add_result",
        "result_id": str(uuid4()),
        "athlete_id": athlete["athlete_id"],
        "event_id": event["event_id"],
        "mark": mark,
        "date": "2026-06-14",
    } | more


def change_result(result_id: str, **changes: Any) -> dict[str, Any]:
    return {"id": str(uuid4()), "type": "change_result", "result_id": result_id} | changes


def remove_result(result_id: str) -> dict[str, Any]:
    return {"id": str(uuid4()), "type": "remove_result", "result_id": result_id}


def test_an_athlete_an_event_and_a_result_are_kept_with_all_their_fields(client: TestClient) -> None:
    alex = add_athlete("Alex", member_id="member-1")
    hundred = add_event("100m", kind="time", place="outdoor")
    jump = add_event("High jump", kind="distance", place="indoor", spec="84cm")
    result = add_result(alex, hundred, 12.34, meeting="Club night", age_group="U16")

    assert sent(client, alex, hundred, jump, result) == [
        {"id": alex["id"], "seq": 1, "changed": True},
        {"id": hundred["id"], "seq": 2, "changed": True},
        {"id": jump["id"], "seq": 3, "changed": True},
        {"id": result["id"], "seq": 4, "changed": True},
    ]
    assert running(client) == {
        "athletes": [{"id": alex["athlete_id"], "name": "Alex", "member_id": "member-1", "seq": 1}],
        "events": [
            {
                "id": hundred["event_id"],
                "name": "100m",
                "kind": "time",
                "spec": None,
                "place": "outdoor",
                "seq": 2,
            },
            {
                "id": jump["event_id"],
                "name": "High jump",
                "kind": "distance",
                "spec": "84cm",
                "place": "indoor",
                "seq": 3,
            },
        ],
        "results": [
            {
                "id": result["result_id"],
                "athlete_id": alex["athlete_id"],
                "event_id": hundred["event_id"],
                "mark": 12.34,
                "date": "2026-06-14",
                "meeting": "Club night",
                "age_group": "U16",
                "removed": False,
                "seq": 4,
            }
        ],
        "seq": 4,
    }


def test_an_athlete_with_no_account_and_a_result_with_no_meeting_are_fine(client: TestClient) -> None:
    alex, mile = add_athlete(), add_event("Mile", place="road")
    sent(client, alex, mile, add_result(alex, mile, 330))
    body = running(client)
    assert body["athletes"][0]["member_id"] is None
    assert (body["results"][0]["meeting"], body["results"][0]["age_group"]) == (None, None)


def test_renaming_an_athlete_changes_the_name_and_saying_the_same_name_changes_nothing(
    client: TestClient,
) -> None:
    alex = add_athlete("Alex")
    sent(client, alex)

    assert sent(client, rename_athlete(alex["athlete_id"], "Alexis"))[0]["changed"] is True
    assert running(client)["athletes"][0] | {"seq": None} == {
        "id": alex["athlete_id"],
        "name": "Alexis",
        "member_id": None,
        "seq": None,
    }
    assert sent(client, rename_athlete(alex["athlete_id"], "Alexis"))[0]["changed"] is False
    assert sent(client, rename_athlete(str(uuid4()), "Nobody"))[0]["changed"] is False


def test_an_athlete_or_event_id_already_used_is_not_added_again(client: TestClient) -> None:
    alex, hundred = add_athlete("Alex"), add_event("100m")
    sent(client, alex, hundred)

    again = alex | {"id": str(uuid4()), "name": "Someone else"}
    event_again = hundred | {"id": str(uuid4()), "name": "200m"}
    assert [r["changed"] for r in sent(client, again, event_again)] == [False, False]
    body = running(client)
    assert (body["athletes"][0]["name"], body["events"][0]["name"]) == ("Alex", "100m")


def test_changing_a_result_replaces_only_what_it_names(client: TestClient) -> None:
    alex, hundred = add_athlete(), add_event()
    result = add_result(alex, hundred, 12.34, meeting="Club night", age_group="U16")
    sent(client, alex, hundred, result)

    sent(client, change_result(result["result_id"], mark=12.1))
    sent(client, change_result(result["result_id"], date="2026-06-20", meeting="County champs"))

    [changed] = running(client)["results"]
    assert (changed["mark"], changed["date"], changed["meeting"], changed["age_group"], changed["seq"]) == (
        12.1,
        "2026-06-20",
        "County champs",
        "U16",
        5,
    )
    assert changed["athlete_id"] == alex["athlete_id"]
    assert changed["event_id"] == hundred["event_id"]


def test_a_change_that_changes_nothing_says_so(client: TestClient) -> None:
    alex, hundred = add_athlete(), add_event()
    result = add_result(alex, hundred, 12.34)
    sent(client, alex, hundred, result)

    [applied] = sent(client, change_result(result["result_id"], mark=12.34, date="2026-06-14"))

    assert applied["changed"] is False
    assert running(client)["results"][0]["seq"] == 3
    assert sent(client, change_result(str(uuid4()), mark=9))[0]["changed"] is False


def test_a_removed_result_comes_as_a_marker_in_the_catch_up_and_drops_out_from_nothing(
    client: TestClient,
) -> None:
    alex, hundred = add_athlete(), add_event()
    result = add_result(alex, hundred)
    sent(client, alex, hundred, result)

    [applied] = sent(client, remove_result(result["result_id"]))

    assert applied["changed"] is True
    [marker] = running(client, after=3)["results"]
    assert (marker["id"], marker["removed"], marker["seq"]) == (result["result_id"], True, 4)
    assert running(client)["results"] == []
    # A removed result stays removed: changing it, removing it or adding its id again changes nothing.
    assert sent(client, change_result(result["result_id"], mark=11))[0]["changed"] is False
    assert sent(client, remove_result(result["result_id"]))[0]["changed"] is False
    assert sent(client, add_result(alex, hundred) | {"result_id": result["result_id"]})[0]["changed"] is False


def test_the_catch_up_after_a_number_has_only_what_changed_since(client: TestClient) -> None:
    alex, sam = add_athlete("Alex"), add_athlete("Sam")
    hundred, mile = add_event("100m"), add_event("Mile", place="road")
    first = add_result(alex, hundred, 12.5)
    sent(client, alex, hundred, first)
    sent(client, sam, mile, add_result(sam, mile, 330), rename_athlete(alex["athlete_id"], "Alexis"))

    caught_up = running(client, after=3)

    assert [a["name"] for a in caught_up["athletes"]] == ["Sam", "Alexis"]
    assert [e["name"] for e in caught_up["events"]] == ["Mile"]
    assert [r["mark"] for r in caught_up["results"]] == [330]
    assert caught_up["seq"] == 7
    assert running(client, after=7) == {"athletes": [], "events": [], "results": [], "seq": 7}


def test_sending_the_same_operation_twice_gets_the_same_answer_and_changes_nothing(
    client: TestClient, store: FakeStore
) -> None:
    alex, hundred = add_athlete(), add_event()
    result = add_result(alex, hundred)
    first = sent(client, alex)
    sent(client, hundred, result)
    logged = len(store.running.log())

    assert sent(client, alex) == first
    assert sent(client, result)[0]["seq"] == 3
    assert len(store.running.log()) == logged
    assert running(client)["seq"] == 3


@pytest.mark.parametrize(
    ("operation", "why"),
    [
        (add_athlete(""), "an athlete with no name"),
        (add_athlete("   "), "an athlete with a name of spaces"),
        (add_athlete("x" * 201), "an athlete with a name over 200 characters"),
        (rename_athlete(str(uuid4()), ""), "a rename to nothing"),
        (add_event(""), "an event with no name"),
        (add_event(kind="height"), "an event of an unknown kind"),
        (add_event(place="pool"), "an event in an unknown place"),
        (add_event(spec=""), "an empty spec"),
        (change_result(str(uuid4())), "a change with nothing in it"),
        (remove_result("not-an-id"), "a result id that isn't one"),
    ],
)
def test_bad_input_is_refused(
    client: TestClient, store: FakeStore, operation: dict[str, Any], why: str
) -> None:
    assert send(client, operation).status_code == 422, why
    assert store.running.log() == []


@pytest.mark.parametrize(
    ("fields", "why"),
    [
        ({"mark": 0}, "a mark of zero"),
        ({"mark": -3.5}, "a negative mark"),
        ({"mark": "fast"}, "a mark that isn't a number"),
        ({"mark": None}, "no mark"),
        ({"date": "14/06/2026"}, "a date that isn't YYYY-MM-DD"),
        ({"date": "2026-06-31"}, "a date that doesn't exist"),
        ({"date": "2026-6-14"}, "a date without its leading zero"),
        ({"meeting": ""}, "an empty meeting"),
        ({"age_group": "   "}, "an age group of spaces"),
    ],
)
def test_a_bad_result_is_refused_and_so_is_its_whole_batch(
    client: TestClient, store: FakeStore, fields: dict[str, Any], why: str
) -> None:
    alex, hundred = add_athlete(), add_event()

    response = send(client, alex, hundred, add_result(alex, hundred) | fields)

    assert response.status_code == 422, why
    assert store.running.log() == []


@pytest.mark.parametrize("fields", [{"mark": 0}, {"mark": -1}, {"date": "tomorrow"}])
def test_a_bad_change_to_a_result_is_refused(
    client: TestClient, store: FakeStore, fields: dict[str, Any]
) -> None:
    assert send(client, change_result(str(uuid4()), **fields)).status_code == 422
    assert store.running.log() == []


def test_a_result_for_an_unknown_athlete_or_event_is_refused_and_the_batch_changes_nothing(
    client: TestClient, store: FakeStore
) -> None:
    alex, hundred = add_athlete(), add_event()
    stranger = add_athlete("Nobody")

    athlete_missing = send(client, alex, hundred, add_result(stranger, hundred))
    event_missing = send(client, alex, hundred, add_result(alex, add_event("Mile")))

    assert athlete_missing.status_code == 422
    assert "No athlete" in athlete_missing.json()["detail"]
    assert event_missing.status_code == 422
    assert "No event" in event_missing.json()["detail"]
    assert store.running.log() == []


def test_an_athlete_and_event_added_earlier_in_the_same_batch_can_have_a_result(client: TestClient) -> None:
    alex, hundred = add_athlete(), add_event()
    sent(client, alex, hundred, add_result(alex, hundred))
    assert len(running(client)["results"]) == 1


def test_the_hub_and_members_may_use_both_endpoints_but_no_one_else(client: TestClient) -> None:
    assert send(client, add_athlete("Alex"), bearer=hub_token()).status_code == 200
    assert send(client, add_athlete("Sam"), bearer=token()).status_code == 200
    assert len(running(client, bearer=hub_token())["athletes"]) == 2
    assert len(running(client, bearer=token())["athletes"]) == 2
    assert client.get("/running").status_code == 401
    assert client.post("/running/operations", json={"operations": [add_athlete()]}).status_code == 401


def test_an_account_outside_the_household_gets_403(client: TestClient, store: FakeStore) -> None:
    outsider = token(oid=STRANGER_OID)

    assert send(client, add_athlete(), bearer=outsider).status_code == 403
    assert client.get("/running", headers={"Authorization": f"Bearer {outsider}"}).status_code == 403
    assert store.running.log() == []


def test_the_log_keeps_who_sent_each_operation_and_what_it_carried(
    client: TestClient, store: FakeStore
) -> None:
    alex, hundred = add_athlete("Alex"), add_event("100m", spec="wind legal")
    send(client, alex, bearer=hub_token())
    sent(client, hundred)

    added, event_added = store.running.log()
    assert added | {"at": None, "_etag": None} == {
        "id": f"op-{alex['id']}",
        "listId": "running",
        "kind": "op",
        "opId": alex["id"],
        "type": "add_athlete",
        "athlete_id": alex["athlete_id"],
        "name": "Alex",
        "seq": 1,
        "changed": True,
        "at": None,
        "sentBy": "hub",
        "_etag": None,
    }
    # The event's own kind (time) doesn't hide that this is an operation in the log.
    assert (event_added["kind"], event_added["eventKind"], event_added["spec"]) == (
        "op",
        "time",
        "wind legal",
    )
    assert event_added["sentBy"] == "ross"


def test_a_saved_change_tells_web_pubsub_for_the_running_list(client: TestClient, live: FakeLive) -> None:
    alex, hundred = add_athlete(), add_event()
    sent(client, alex, hundred)
    assert live.messages == [("running", 2)]

    # Nothing changed, so nothing to tell.
    sent(client, alex)
    assert live.messages == [("running", 2)]


def test_running_and_the_other_lists_are_kept_apart(client: TestClient, store: FakeStore) -> None:
    sent(client, add_athlete())
    assert store.shopping.docs == {}
    assert store.meals.docs == {}
    assert store.running.read("counter")["seq"] == 1  # type: ignore[index]


def test_an_operation_and_its_counter_are_written_together_and_a_clash_is_tried_again(
    client: TestClient, store: FakeStore
) -> None:
    alex = add_athlete("Alex")
    sent(client, alex)

    # Another request takes the next number first: this one is tried again with the one after.
    def another_request() -> None:
        store.running.docs["counter"] = store.running.docs["counter"] | {"seq": 2, "_etag": "someone-else"}

    store.running.before_next_commit = another_request
    [result] = sent(client, rename_athlete(alex["athlete_id"], "Alexis"))

    assert result == {"id": result["id"], "seq": 3, "changed": True}
    assert [doc["seq"] for doc in store.running.log()] == [1, 3]


def test_a_store_that_always_clashes_is_a_503(client: TestClient, store: FakeStore) -> None:
    store.running.always_clash = True
    assert send(client, add_athlete()).status_code == 503


def test_clash_is_the_lists_one() -> None:
    # Running reuses the lists' transactional batch and its Clash, so the Cosmos partition serves all of them.
    from familyhub_api import running

    assert running.Clash is Clash
