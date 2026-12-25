"""The release the Hub reports (#188), through the API, with the lists' stand-in for Cosmos DB."""

import threading
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from test_lists import START, Clock, FakeStore
from test_sign_in import MEMBER_OID, SETTINGS, TENANT_KEY, FakeAccounts, hub_token, token

from familyhub_api import main
from familyhub_api.auth import TokenChecker
from familyhub_api.hub_version import REMEMBERED_FOR
from familyhub_api.main import create_app


def client_for(store: FakeStore, clock: Clock) -> TestClient:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    accounts = FakeAccounts({MEMBER_OID: "ross"})
    return TestClient(create_app(checker=checker, accounts=accounts, store=store, clock=clock))


@pytest.fixture
def store() -> FakeStore:
    return FakeStore()


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def client(store: FakeStore, clock: Clock) -> TestClient:
    return client_for(store, clock)


def report(client: TestClient, version: Any = "2026.11.20.73", bearer: str | None = None) -> int:
    headers = {"Authorization": f"Bearer {bearer}"} if bearer is not None else {}
    return client.put("/hub/version", json={"version": version}, headers=headers).status_code


def test_health_gives_the_last_version_reported_and_when(client: TestClient, clock: Clock) -> None:
    assert report(client, "2026.11.20.73", hub_token()) == 204
    clock.now += timedelta(days=1)
    assert report(client, "2026.11.21.74", hub_token()) == 204

    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["hub"]["version"] == "2026.11.21.74"
    assert datetime.fromisoformat(body["hub"]["reported_at"]) == START + timedelta(days=1)


def test_health_says_when_no_version_has_been_reported(client: TestClient) -> None:
    body = client.get("/health").json()

    assert body.keys() == {"status", "started_at", "uptime_seconds", "hub"}
    assert body["hub"] is None


def test_the_version_survives_a_restart_of_the_backend(
    client: TestClient, store: FakeStore, clock: Clock
) -> None:
    report(client, bearer=hub_token())
    before = client.get("/health").json()["hub"]

    assert before is not None
    assert client_for(store, clock).get("/health").json()["hub"] == before


def test_only_the_hub_can_report(client: TestClient, store: FakeStore) -> None:
    assert report(client, bearer=token()) == 403
    assert report(client) == 401
    assert store.hub.docs == {}


@pytest.mark.parametrize(
    "version",
    ["", "1766671200000", "2026.13.20.73", "2026.11.20", "2026.11.20.73\n", "2026.11.20.73 <b>", None, 5],
)
def test_a_value_that_isn_t_a_release_is_refused(client: TestClient, store: FakeStore, version: Any) -> None:
    assert report(client, version, hub_token()) == 422
    assert store.hub.docs == {}


def test_health_is_still_ok_when_the_store_can_t_be_read(
    client: TestClient, store: FakeStore, clock: Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    report(client, bearer=hub_token())
    clock.now += REMEMBERED_FOR

    def fail(_doc_id: str) -> None:
        raise ConnectionError("No Cosmos DB")

    monkeypatch.setattr(store.hub, "read", fail)

    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["hub"] is None


def test_two_reports_at_once_ask_the_hub_to_try_again(client: TestClient, store: FakeStore) -> None:
    store.hub.always_clash = True

    assert report(client, bearer=hub_token()) == 503


class HangingStore(FakeStore):
    """A store that doesn't connect until it's let go or 5 seconds pass, and counts the tries."""

    def __init__(self) -> None:
        super().__init__()
        self.tries = 0
        self.let_go = threading.Event()
        self.gave_up = False

    def partition(self, list_id: str) -> Any:
        self.tries += 1
        if not self.let_go.wait(5):
            self.gave_up = True
        return super().partition(list_id)


@pytest.fixture
def hanging(monkeypatch: pytest.MonkeyPatch) -> Iterator[HangingStore]:
    monkeypatch.setattr(main, "VERSION_READ_SECONDS", 0.1)
    store = HangingStore()
    yield store
    store.let_go.set()


def test_health_answers_without_the_version_when_the_store_hangs(hanging: HangingStore, clock: Clock) -> None:
    response = client_for(hanging, clock).get("/health")

    # The store was still hanging, so /health stopped waiting at its own limit.
    assert hanging.tries == 1
    assert not hanging.gave_up
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["hub"] is None


def test_health_s_limit_is_well_under_the_deploy_check_s() -> None:
    # The deploy's check waits 30 seconds for /health (infra/azure-pipelines.yml).
    # The fixture above shortens the limit, so only this test sees its real value.
    assert 0 < main.VERSION_READ_SECONDS <= 10


def test_a_hanging_store_holds_up_one_thread_however_often_health_is_asked(
    hanging: HangingStore, clock: Clock
) -> None:
    # In a with, so every request shares one event loop and its threads, as when deployed.
    with client_for(hanging, clock) as client, ThreadPoolExecutor(60) as callers:
        answers = list(callers.map(lambda _: client.get("/health"), range(120)))
        # Other requests, which do need a thread, still answer.
        me = client.get("/me", headers={"Authorization": f"Bearer {hub_token()}"})

    assert {answer.status_code for answer in answers} == {200}
    assert me.status_code == 200
    assert hanging.tries == 1


def test_the_version_is_read_once_a_minute_at_most(
    store: FakeStore, clock: Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    report(client_for(store, clock), bearer=hub_token())
    reads: list[str] = []
    read = store.hub.read
    monkeypatch.setattr(store.hub, "read", lambda doc_id: reads.append(doc_id) or read(doc_id))
    client = client_for(store, clock)

    versions = [client.get("/health").json()["hub"]["version"] for _ in range(3)]
    assert versions == ["2026.11.20.73"] * 3
    assert len(reads) == 1

    clock.now += REMEMBERED_FOR
    client.get("/health")
    assert len(reads) == 2


def test_a_new_report_shows_at_once(client: TestClient) -> None:
    assert client.get("/health").json()["hub"] is None

    report(client, bearer=hub_token())

    assert client.get("/health").json()["hub"]["version"] == "2026.11.20.73"
