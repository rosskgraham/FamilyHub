"""scripts/running.py check, against the API with test_lists' stand-in for Cosmos DB. Made-up data."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from running import check
from test_lists import Clock, FakeStore
from test_sign_in import MEMBER_OID, SETTINGS, TENANT_KEY, FakeAccounts, hub_token

from familyhub_api.auth import TokenChecker
from familyhub_api.main import create_app


class InMemoryApi:
    """The script's Api, calling the app in memory instead of over HTTP, as the Hub."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.headers = {"Authorization": f"Bearer {hub_token()}"}

    def send(self, *operations: dict[str, Any]) -> list[dict[str, Any]]:
        body = {"operations": list(operations)}
        response = self.client.post("/running/operations", json=body, headers=self.headers)
        assert response.status_code == 200, response.text
        return response.json()["results"]

    def running(self, after: int = 0) -> dict[str, Any]:
        response = self.client.get("/running", params={"after": after}, headers=self.headers)
        assert response.status_code == 200, response.text
        return response.json()


@pytest.fixture
def api() -> InMemoryApi:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    accounts = FakeAccounts({MEMBER_OID: "ross"})
    app = create_app(checker=checker, accounts=accounts, store=FakeStore(), clock=Clock())
    return InMemoryApi(TestClient(app))


def test_check_passes_and_leaves_the_athlete_and_event_and_a_removed_result(
    api: InMemoryApi, capsys: pytest.CaptureFixture[str]
) -> None:
    assert check(api, "Test athlete", "100m", "time", "outdoor", 12.5, "2026-06-14") == 0  # type: ignore[arg-type]
    assert "All good." in capsys.readouterr().out
    kept = api.running()
    assert [a["name"] for a in kept["athletes"]] == ["Test athlete"]
    assert [e["name"] for e in kept["events"]] == ["100m"]
    assert kept["results"] == []
    assert kept["seq"] == 4


def test_a_second_check_reuses_the_athlete_and_event(api: InMemoryApi) -> None:
    check(api, "Test athlete", "100m", "time", "outdoor", 12.5, "2026-06-14")  # type: ignore[arg-type]
    assert check(api, "Test athlete", "100m", "time", "outdoor", 12.4, "2026-06-15") == 0  # type: ignore[arg-type]
    kept = api.running()
    assert (len(kept["athletes"]), len(kept["events"])) == (1, 1)
