"""scripts/photos.py check, against the API with test_lists' stand-in for Cosmos DB, and a stand-in for the
photos account that refuses what a SAS URL doesn't allow."""

from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient
from photos import check
from test_lists import Clock, FakeStore
from test_photos import ACCOUNT_URL, FakeBlobService
from test_sign_in import MEMBER_OID, SETTINGS, TENANT_KEY, FakeAccounts, hub_token

from familyhub_api.auth import TokenChecker
from familyhub_api.main import create_app
from familyhub_api.photo_blobs import AzurePhotoBlobs


class InMemoryApi:
    """The script's Api, calling the app in memory instead of over HTTP, as the Hub."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.headers = {"Authorization": f"Bearer {hub_token()}"}

    def ask_upload(self, body: dict[str, Any]) -> tuple[int, Any]:
        response = self.client.post("/photos/uploads", json=body, headers=self.headers)
        return response.status_code, response.json()

    def send(self, *operations: dict[str, Any]) -> list[dict[str, Any]]:
        body = {"operations": list(operations)}
        response = self.client.post("/photos/operations", json=body, headers=self.headers)
        assert response.status_code == 200, response.text
        return response.json()["results"]

    def photos(self, after: int = 0) -> dict[str, Any]:
        response = self.client.get("/photos", params={"after": after}, headers=self.headers)
        assert response.status_code == 200, response.text
        return response.json()


class SasBlobs:
    """Answers as the Blob service would, roughly: a signature is good only for the blob it was made for, and
    sp says what it allows."""

    def __init__(self, service: FakeBlobService) -> None:
        self.service = service
        self.signed_for: dict[str, str] = {}

    def __call__(self, method: str, url: str, body: bytes | None) -> int:
        parsed = urlparse(url)
        query = {k: v[0] for k, v in parse_qs(parsed.query).items()}
        name = parsed.path.rsplit("/", 1)[1]
        if self.signed_for.setdefault(query["sig"], name) != name:
            return 403
        allowed = query["sp"]
        if method == "PUT":
            if "w" in allowed or ("c" in allowed and name not in self.service.blobs):
                self.service.blobs[name] = body or b""
                return 201
            return 409 if "c" in allowed else 403
        if "r" not in allowed:
            return 403
        return 200 if name in self.service.blobs else 404


@pytest.fixture
def service() -> FakeBlobService:
    return FakeBlobService()


@pytest.fixture
def api(service: FakeBlobService) -> InMemoryApi:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    accounts = FakeAccounts({MEMBER_OID: "ross"})
    blobs = AzurePhotoBlobs(ACCOUNT_URL, connect=lambda: service)
    app = create_app(checker=checker, accounts=accounts, store=FakeStore(), clock=Clock(), photo_blobs=blobs)
    return InMemoryApi(TestClient(app))


def test_check_passes_and_leaves_only_a_deleted_test_photo(
    api: InMemoryApi, service: FakeBlobService, capsys: pytest.CaptureFixture[str]
) -> None:
    assert check(api, SasBlobs(service)) == 0
    assert "All good." in capsys.readouterr().out
    assert api.photos()["photos"] == []
    [deleted] = api.photos(1)["photos"]
    assert deleted["deleted"] is True


def test_check_fails_if_the_upload_url_could_overwrite(
    api: InMemoryApi, service: FakeBlobService, capsys: pytest.CaptureFixture[str]
) -> None:
    blobs = SasBlobs(service)

    def lenient(method: str, url: str, body: bytes | None) -> int:
        # Overwrites, as a URL with sp=w would.
        if method == "PUT":
            service.blobs[urlparse(url).path.rsplit("/", 1)[1]] = body or b""
            return 201
        return blobs(method, url, body)

    assert check(api, lenient) > 0
    assert "FAIL a second PUT to it is refused" in capsys.readouterr().out
