"""scripts/todos.py check, against the API with test_lists' stand-in for Cosmos DB."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from test_lists import Clock, FakeStore
from test_sign_in import MEMBER_OID, SETTINGS, TENANT_KEY, FakeAccounts, hub_token
from todos import TEST_DATE, check

from familyhub_api.auth import TokenChecker
from familyhub_api.main import create_app


class InMemoryApi:
    """The script's Api, calling the app in memory instead of over HTTP, as the Hub."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.headers = {"Authorization": f"Bearer {hub_token()}"}

    def send(self, *operations: dict[str, Any]) -> list[dict[str, Any]]:
        body = {"operations": list(operations)}
        response = self.client.post("/lists/todos/operations", json=body, headers=self.headers)
        assert response.status_code == 200, response.text
        return response.json()["results"]

    def status(self, *operations: dict[str, Any]) -> int:
        body = {"operations": list(operations)}
        return self.client.post("/lists/todos/operations", json=body, headers=self.headers).status_code

    def todos(self, after: int = 0) -> dict[str, Any]:
        response = self.client.get("/lists/todos/items", params={"after": after}, headers=self.headers)
        assert response.status_code == 200, response.text
        return response.json()


@pytest.fixture
def store() -> FakeStore:
    return FakeStore()


@pytest.fixture
def api(store: FakeStore) -> InMemoryApi:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    accounts = FakeAccounts({MEMBER_OID: "ross"})
    return InMemoryApi(TestClient(create_app(checker=checker, accounts=accounts, store=store, clock=Clock())))


def test_check_passes_and_leaves_only_removed_todos(
    api: InMemoryApi, store: FakeStore, capsys: pytest.CaptureFixture[str]
) -> None:
    assert check(api) == 0
    out = capsys.readouterr().out
    assert "All good." in out and "FAIL" not in out
    assert api.todos() == {"todos": [], "seq": 8}
    assert [doc["sentBy"] for doc in store.todos.log()] == ["hub"] * 8


def test_check_fails_if_a_tick_doesn_t_move_a_repeating_todo_on(
    api: InMemoryApi, capsys: pytest.CaptureFixture[str]
) -> None:
    send = api.send

    def ticks_without_moving_on(*operations: dict[str, Any]) -> list[dict[str, Any]]:
        return send(*(o for o in operations if not (o["type"] == "tick" and "occurrence" in o)))

    api.send = ticks_without_moving_on  # type: ignore[method-assign]

    assert check(api) > 0
    assert "FAIL ticked, it moved to the next year" in capsys.readouterr().out


def test_check_uses_only_its_far_off_date() -> None:
    assert TEST_DATE == "2099-12-31"
