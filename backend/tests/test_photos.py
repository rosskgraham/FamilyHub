"""Photos in the backend (#143, ADR 0019), through the API: the upload SAS, the add, delete and restore
operations, the catch-up with read SAS URLs, the cap and the 30-day purge. Cosmos DB is test_lists' stand-in,
and the photos storage account is a stand-in for the Blob service, so the real SAS-making code is what's
tested, signed with a made-up user delegation key."""

import base64
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

import pytest
from azure.core.exceptions import ResourceNotFoundError
from azure.storage.blob import UserDelegationKey
from fastapi.testclient import TestClient
from test_lists import START, Clock, FakeStore
from test_live import FakeLive
from test_sign_in import MEMBER_OID, SETTINGS, TENANT_KEY, FakeAccounts, hub_token, token

from familyhub_api import photos as photos_module
from familyhub_api.auth import TokenChecker
from familyhub_api.main import create_app, purge_deleted_photos, sweep_orphan_uploads
from familyhub_api.photo_blobs import AzurePhotoBlobs

ACCOUNT_URL = "https://stphotostest.blob.core.windows.net"
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 100
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"\x00" * 100


class FakeProperties:
    def __init__(self, size: int) -> None:
        self.size = size


class FakeDownload:
    def __init__(self, data: bytes) -> None:
        self._data = data

    def readall(self) -> bytes:
        return self._data


class FakeBlobClient:
    def __init__(self, service: "FakeBlobService", name: str) -> None:
        self._service = service
        self._name = name

    def get_blob_properties(self) -> FakeProperties:
        if self._name not in self._service.blobs:
            raise ResourceNotFoundError("The specified blob does not exist.")
        return FakeProperties(len(self._service.blobs[self._name]))

    def download_blob(self, offset: int = 0, length: int | None = None) -> FakeDownload:
        if self._name not in self._service.blobs:
            raise ResourceNotFoundError("The specified blob does not exist.")
        data = self._service.blobs[self._name]
        return FakeDownload(data[offset : offset + length if length is not None else None])

    def delete_blob(self) -> None:
        if self._name not in self._service.blobs:
            raise ResourceNotFoundError("The specified blob does not exist.")
        del self._service.blobs[self._name]
        self._service.deleted.append(self._name)
        if self._service.on_delete is not None:
            self._service.on_delete(self._name)


class FakeListed:
    def __init__(self, name: str, created: datetime) -> None:
        self.name = name
        self.creation_time = created


class FakeContainer:
    def __init__(self, service: "FakeBlobService") -> None:
        self._service = service

    def list_blobs(self) -> Any:
        if self._service.listing_fails:
            raise RuntimeError("the container can't be listed")
        for name in list(self._service.blobs):
            yield FakeListed(name, self._service.created.get(name, START))


class FakeBlobService:
    """The photos container's blobs by name, and the user delegation keys asked for."""

    def __init__(self) -> None:
        self.blobs: dict[str, bytes] = {}
        self.created: dict[str, datetime] = {}
        self.listing_fails = False
        self.on_delete: Any = None
        self.deleted: list[str] = []
        self.keys_asked: list[tuple[datetime, datetime]] = []

    def get_user_delegation_key(
        self, key_start_time: datetime, key_expiry_time: datetime
    ) -> UserDelegationKey:
        self.keys_asked.append((key_start_time, key_expiry_time))
        key = UserDelegationKey()
        key.signed_oid = "66666666-6666-6666-6666-666666666666"
        key.signed_tid = "77777777-7777-7777-7777-777777777777"
        key.signed_start = key_start_time.strftime("%Y-%m-%dT%H:%M:%SZ")
        key.signed_expiry = key_expiry_time.strftime("%Y-%m-%dT%H:%M:%SZ")
        key.signed_service = "b"
        key.signed_version = "2025-11-05"
        key.value = base64.b64encode(b"not a real key, only for the tests").decode()
        return key

    def get_container_client(self, container: str) -> FakeContainer:
        assert container == "photos"
        return FakeContainer(self)

    def get_blob_client(self, container: str, blob: str) -> FakeBlobClient:
        assert container == "photos"
        return FakeBlobClient(self, blob)


@pytest.fixture
def store() -> FakeStore:
    return FakeStore()


@pytest.fixture
def live() -> FakeLive:
    return FakeLive()


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def service() -> FakeBlobService:
    return FakeBlobService()


@pytest.fixture
def blobs(service: FakeBlobService) -> AzurePhotoBlobs:
    return AzurePhotoBlobs(ACCOUNT_URL, connect=lambda: service)


@pytest.fixture
def client(store: FakeStore, live: FakeLive, clock: Clock, blobs: AzurePhotoBlobs) -> TestClient:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    accounts = FakeAccounts({MEMBER_OID: "ross"})
    return TestClient(
        create_app(checker=checker, accounts=accounts, store=store, live=live, clock=clock, photo_blobs=blobs)
    )


def sha() -> str:
    return uuid4().hex + uuid4().hex


def headers(bearer: str | None = None) -> dict[str, str]:
    return {"Authorization": f"Bearer {bearer or token()}"}


def ask_upload(
    client: TestClient,
    photo_id: str | None = None,
    sha256: str | None = None,
    size: int = 400_000,
    bearer: str | None = None,
) -> Any:
    body = {
        "photo_id": photo_id or str(uuid4()),
        "sha256": sha256 or sha(),
        "size": size,
        "taken_at": "2026-11-28T14:03:00",
    }
    return client.post("/photos/uploads", json=body, headers=headers(bearer))


def send(client: TestClient, *operations: dict[str, Any], bearer: str | None = None) -> Any:
    return client.post("/photos/operations", json={"operations": list(operations)}, headers=headers(bearer))


def sent(client: TestClient, *operations: dict[str, Any]) -> list[dict[str, Any]]:
    response = send(client, *operations)
    assert response.status_code == 200, response.text
    return response.json()["results"]


def photos(client: TestClient, after: int = 0, bearer: str | None = None) -> Any:
    response = client.get("/photos", params={"after": after}, headers=headers(bearer))
    assert response.status_code == 200, response.text
    return response.json()


def add(photo_id: str, sha256: str | None = None, op_id: str | None = None) -> dict[str, Any]:
    return {
        "id": op_id or str(uuid4()),
        "type": "add",
        "photo_id": photo_id,
        "sha256": sha256 or sha(),
        "taken_at": "2026-11-28T14:03:00",
        "width": 1920,
        "height": 1440,
    }


def delete(photo_id: str, op_id: str | None = None) -> dict[str, Any]:
    return {"id": op_id or str(uuid4()), "type": "delete", "photo_id": photo_id}


def restore(photo_id: str, op_id: str | None = None) -> dict[str, Any]:
    return {"id": op_id or str(uuid4()), "type": "restore", "photo_id": photo_id}


def uploaded(service: FakeBlobService, photo_id: str | None = None, data: bytes = JPEG) -> str:
    """A photo as if the phone had PUT it with its SAS URL."""
    photo_id = photo_id or str(uuid4())
    service.blobs[f"{photo_id}.jpg"] = data
    return photo_id


def added(client: TestClient, service: FakeBlobService, sha256: str | None = None) -> str:
    photo_id = uploaded(service)
    sent(client, add(photo_id, sha256))
    return photo_id


def sas(url: str) -> tuple[str, dict[str, str]]:
    parsed = urlparse(url)
    return f"{parsed.scheme}://{parsed.netloc}{parsed.path}", {
        k: v[0] for k, v in parse_qs(parsed.query).items()
    }


def sas_time(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def test_an_upload_request_answers_a_create_only_sas_on_that_one_blob_for_15_minutes(
    client: TestClient,
) -> None:
    photo_id = str(uuid4())

    response = ask_upload(client, photo_id)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["photo_id"] == photo_id
    assert body["restored"] is False
    where, query = sas(body["url"])
    assert where == f"{ACCOUNT_URL}/photos/{photo_id}.jpg"
    # Create only, on a blob (sr=b), over HTTPS, signed with a user delegation key (skoid).
    assert query["sp"] == "c"
    assert query["sr"] == "b"
    assert query["spr"] == "https"
    assert "skoid" in query and "sig" in query
    assert sas_time(query["se"]) == START + timedelta(minutes=15)
    assert datetime.fromisoformat(body["expires_at"]) == START + timedelta(minutes=15)


@pytest.mark.parametrize("bearer", [None, "not-a-token"])
def test_photos_need_sign_in(client: TestClient, bearer: str | None) -> None:
    auth = {"Authorization": f"Bearer {bearer}"} if bearer else {}
    body = {"photo_id": str(uuid4()), "sha256": sha(), "size": 1000}
    assert client.post("/photos/uploads", json=body, headers=auth).status_code == 401
    assert client.post("/photos/operations", json={"operations": []}, headers=auth).status_code == 401
    assert client.get("/photos", headers=auth).status_code == 401


def test_the_hub_can_ask_to_upload_add_delete_restore_and_read(
    client: TestClient, service: FakeBlobService
) -> None:
    hub = hub_token()
    photo_id = str(uuid4())
    assert ask_upload(client, photo_id, bearer=hub).status_code == 200
    uploaded(service, photo_id)
    assert send(client, add(photo_id), delete(photo_id), restore(photo_id), bearer=hub).status_code == 200
    [photo] = photos(client, bearer=hub)["photos"]
    assert photo["id"] == photo_id
    assert photo["added_by"] == "hub"


def test_an_upload_request_for_a_photo_over_3_mb_is_refused(client: TestClient) -> None:
    refused = ask_upload(client, size=3 * 1024 * 1024 + 1)
    assert refused.status_code == 413
    assert refused.json()["detail"]["reason"] == "too_big"


def test_an_upload_request_matching_a_live_photo_answers_409_with_its_id(
    client: TestClient, service: FakeBlobService
) -> None:
    same = sha()
    first = added(client, service, same)

    response = ask_upload(client, sha256=same)

    assert response.status_code == 409
    assert response.json()["detail"]["photo_id"] == first


def test_an_upload_request_matching_a_deleted_photo_restores_it(
    client: TestClient, service: FakeBlobService, live: FakeLive
) -> None:
    same = sha()
    first = added(client, service, same)
    sent(client, delete(first))
    live.messages.clear()

    response = ask_upload(client, sha256=same)

    assert response.status_code == 200, response.text
    assert response.json() == {"photo_id": first, "url": None, "expires_at": None, "restored": True}
    [photo] = photos(client)["photos"]
    assert (photo["id"], photo["deleted"]) == (first, False)
    assert live.messages == [("photos", 3)]


def test_an_added_photo_is_kept_with_who_added_it_and_a_read_only_url_for_an_hour(
    client: TestClient, service: FakeBlobService, live: FakeLive
) -> None:
    photo_id = uploaded(service)
    operation = add(photo_id)

    assert sent(client, operation) == [{"id": operation["id"], "seq": 1, "changed": True}]

    caught_up = photos(client)
    assert caught_up["seq"] == 1
    [photo] = caught_up["photos"]
    url = photo.pop("url")
    assert photo == {
        "id": photo_id,
        "sha256": operation["sha256"],
        "taken_at": "2026-11-28T14:03:00",
        "width": 1920,
        "height": 1440,
        "added_by": "ross",
        "added_at": "2026-11-22T09:00:00Z",
        "deleted": False,
        "deleted_at": None,
        "purged": False,
        "seq": 1,
    }
    where, query = sas(url)
    assert where == f"{ACCOUNT_URL}/photos/{photo_id}.jpg"
    assert (query["sp"], query["sr"], query["spr"]) == ("r", "b", "https")
    assert sas_time(query["se"]) == START + timedelta(hours=1)
    assert live.messages == [("photos", 1)]


@pytest.mark.parametrize(
    ("data", "reason", "code"),
    [
        (None, "missing", "missing"),
        (b"\xff\xd8\xff" + b"\x00" * (3 * 1024 * 1024), "too big", "too_big"),
        (PNG, "not a JPEG", "not_a_jpeg"),
        (WEBP, "not a JPEG", "not_a_jpeg"),
        (b"\xff\xd8", "not a JPEG", "not_a_jpeg"),
    ],
)
def test_adding_a_blob_that_is_missing_too_big_or_not_a_jpeg_is_refused_and_the_blob_deleted(
    client: TestClient,
    service: FakeBlobService,
    store: FakeStore,
    live: FakeLive,
    data: bytes | None,
    reason: str,
    code: str,
) -> None:
    photo_id = str(uuid4())
    if data is not None:
        uploaded(service, photo_id, data)

    response = send(client, add(photo_id))

    assert response.status_code == 422
    assert response.json()["detail"]["photo_id"] == photo_id
    assert reason in response.json()["detail"]["message"]
    assert response.json()["detail"]["reason"] == code
    assert f"{photo_id}.jpg" not in service.blobs
    assert store.photos.log() == []
    assert live.messages == []


def test_adding_a_photo_whose_hash_matches_a_live_one_is_refused_and_its_blob_deleted(
    client: TestClient, service: FakeBlobService
) -> None:
    same = sha()
    first = added(client, service, same)
    second = uploaded(service)

    response = send(client, add(second, same))

    assert response.status_code == 409
    assert response.json()["detail"]["photo_id"] == first
    assert f"{second}.jpg" not in service.blobs
    assert f"{first}.jpg" in service.blobs


def test_add_delete_and_restore_sent_twice_change_nothing_the_second_time(
    client: TestClient, service: FakeBlobService, store: FakeStore, live: FakeLive
) -> None:
    photo_id = uploaded(service)
    operations = [add(photo_id), delete(photo_id), restore(photo_id)]
    for operation in operations:
        first = sent(client, operation)
        assert first[0]["changed"] is True
        logged = len(store.photos.log())
        messages = len(live.messages)

        again = sent(client, operation)

        assert again == first
        assert len(store.photos.log()) == logged
        assert len(live.messages) == messages
    assert live.messages == [("photos", 1), ("photos", 2), ("photos", 3)]
    # Adding the same photo with a new operation id changes nothing either.
    assert sent(client, add(photo_id))[0]["changed"] is False


def test_deleting_a_deleted_photo_or_restoring_a_live_one_changes_nothing(
    client: TestClient, service: FakeBlobService
) -> None:
    photo_id = added(client, service)
    assert sent(client, restore(photo_id))[0]["changed"] is False
    sent(client, delete(photo_id))
    assert sent(client, delete(photo_id))[0]["changed"] is False


def test_the_catch_up_gives_only_what_changed_after_n_and_deleted_photos_without_a_url(
    client: TestClient, service: FakeBlobService, clock: Clock
) -> None:
    kept = added(client, service)
    gone = added(client, service)
    clock.now = START + timedelta(minutes=5)
    sent(client, delete(gone))

    caught_up = photos(client, after=2)

    assert caught_up["seq"] == 3
    [photo] = caught_up["photos"]
    assert (photo["id"], photo["deleted"], photo["url"]) == (gone, True, None)
    assert photo["deleted_at"] == "2026-11-22T09:05:00Z"
    # From nothing, only the live photos.
    assert [p["id"] for p in photos(client)["photos"]] == [kept]
    assert photos(client, after=3)["photos"] == []


def test_the_delegation_key_is_reused_and_renewed_before_it_runs_out(
    client: TestClient, service: FakeBlobService, clock: Clock
) -> None:
    ask_upload(client)
    ask_upload(client)
    assert len(service.keys_asked) == 1
    start, expiry = service.keys_asked[0]
    # Azure allows a user delegation key at most 7 days.
    assert expiry - start <= timedelta(days=7)

    clock.now = START + timedelta(days=1)
    ask_upload(client)
    assert len(service.keys_asked) == 2


def test_with_5000_photos_not_purged_uploads_are_refused_until_one_is_purged(
    client: TestClient,
    service: FakeBlobService,
    clock: Clock,
    live: FakeLive,
    store: FakeStore,
    blobs: AzurePhotoBlobs,
) -> None:
    assert photos_module.MOST_PHOTOS == 5000
    ids = [uploaded(service) for _ in range(5000)]
    for start in range(0, 5000, 100):
        sent(client, *(add(photo_id) for photo_id in ids[start : start + 100]))
    # A deleted photo still counts until it's purged.
    sent(client, delete(ids[0]))

    refused = ask_upload(client)
    assert refused.status_code == 507
    assert "5,000" in refused.json()["detail"]
    # Adding one more is refused too, and its blob deleted.
    extra = uploaded(service)
    assert send(client, add(extra)).status_code == 507
    assert f"{extra}.jpg" not in service.blobs

    clock.now = START + timedelta(days=31)
    purge_deleted_photos(store=store, blobs=blobs, live=live, clock=clock)

    assert ask_upload(client).status_code == 200


def test_the_timer_purges_photos_deleted_over_30_days_ago_and_the_catch_up_says_so(
    client: TestClient,
    service: FakeBlobService,
    clock: Clock,
    store: FakeStore,
    live: FakeLive,
    blobs: AzurePhotoBlobs,
) -> None:
    old = added(client, service)
    recent = added(client, service)
    kept = added(client, service)
    sent(client, delete(old))
    clock.now = START + timedelta(days=10)
    sent(client, delete(recent))
    live.messages.clear()

    clock.now = START + timedelta(days=30, minutes=1)
    purged = purge_deleted_photos(store=store, blobs=blobs, live=live, clock=clock)

    assert purged == 1
    assert f"{old}.jpg" not in service.blobs
    assert f"{recent}.jpg" in service.blobs and f"{kept}.jpg" in service.blobs
    [photo] = photos(client, after=5)["photos"]
    assert (photo["id"], photo["purged"], photo["url"]) == (old, True, None)
    assert live.messages == [("photos", 6)]
    # Gone for good: restoring it changes nothing, and running the timer again purges nothing more.
    assert sent(client, restore(old))[0]["changed"] is False
    assert purge_deleted_photos(store=store, blobs=blobs, live=live, clock=clock) == 0


def test_the_timer_carries_on_if_a_purged_photo_s_blob_is_already_gone(
    client: TestClient, service: FakeBlobService, clock: Clock, store: FakeStore, blobs: AzurePhotoBlobs
) -> None:
    old = added(client, service)
    sent(client, delete(old))
    del service.blobs[f"{old}.jpg"]
    clock.now = START + timedelta(days=31)

    assert purge_deleted_photos(store=store, blobs=blobs, live=None, clock=clock) == 1


def test_a_purged_photo_s_hash_can_be_uploaded_again(
    client: TestClient, service: FakeBlobService, clock: Clock, store: FakeStore, blobs: AzurePhotoBlobs
) -> None:
    same = sha()
    old = added(client, service, same)
    sent(client, delete(old))
    clock.now = START + timedelta(days=31)
    purge_deleted_photos(store=store, blobs=blobs, live=None, clock=clock)

    again = ask_upload(client, sha256=same)
    assert again.status_code == 200
    new = again.json()["photo_id"]
    uploaded(service, new)
    assert sent(client, add(new, same))[0]["changed"] is True


def test_a_photo_id_already_used_is_refused(client: TestClient, service: FakeBlobService) -> None:
    photo_id = added(client, service)
    response = ask_upload(client, photo_id)
    assert response.status_code == 409
    assert response.json()["detail"]["photo_id"] == photo_id


def test_without_the_photos_account_photos_are_unavailable(store: FakeStore) -> None:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    app = create_app(checker=checker, accounts=FakeAccounts({MEMBER_OID: "ross"}), store=store)
    client = TestClient(app)
    assert client.get("/photos", headers=headers()).status_code == 503


@pytest.mark.parametrize(
    "body",
    [
        {"photo_id": "not-a-uuid", "sha256": "a" * 64, "size": 1000},
        {"photo_id": str(uuid4()), "sha256": "A" * 64, "size": 1000},
        {"photo_id": str(uuid4()), "sha256": "a" * 63, "size": 1000},
        {"photo_id": str(uuid4()), "sha256": "a" * 64, "size": 0},
        {"photo_id": str(uuid4()), "sha256": "a" * 64, "size": 1000, "taken_at": "yesterday"},
    ],
)
def test_a_bad_upload_request_is_a_422(client: TestClient, body: dict[str, Any]) -> None:
    assert client.post("/photos/uploads", json=body, headers=headers()).status_code == 422


# The sweep of uploads that never reached the photos log (#154).
LONG_AGO = START - timedelta(days=30)


def orphan(service: FakeBlobService, created: datetime = LONG_AGO, name: str | None = None) -> str:
    name = name or f"{uuid4()}.jpg"
    service.blobs[name] = JPEG
    service.created[name] = created
    return name


def sweep(store: FakeStore, blobs: AzurePhotoBlobs, clock: Clock) -> int:
    return sweep_orphan_uploads(store=store, blobs=blobs, clock=clock)


def test_the_sweep_deletes_a_blob_with_no_photo_over_7_days_old_and_keeps_newer_ones(
    service: FakeBlobService, store: FakeStore, blobs: AzurePhotoBlobs, clock: Clock
) -> None:
    clock.now = START + timedelta(days=8)
    old = orphan(service, START)
    exactly_7 = orphan(service, START + timedelta(days=1))
    recent = orphan(service, START + timedelta(days=5))

    assert sweep(store, blobs, clock) == 1

    assert old not in service.blobs
    assert exactly_7 in service.blobs and recent in service.blobs


def test_the_sweep_never_deletes_the_blob_of_a_photo_in_any_state(
    client: TestClient, service: FakeBlobService, store: FakeStore, blobs: AzurePhotoBlobs, clock: Clock
) -> None:
    shown = added(client, service)
    deleted_1 = added(client, service)
    deleted_29 = added(client, service)
    purged = added(client, service)
    sent(client, delete(purged))
    clock.now = START + timedelta(days=2)
    sent(client, delete(deleted_29))
    clock.now = START + timedelta(days=30)
    sent(client, delete(deleted_1))
    clock.now = START + timedelta(days=31)
    assert purge_deleted_photos(store=store, blobs=blobs, live=None, clock=clock) == 1
    # The purged photo's blob is back, as if the purge had not removed it: the document alone protects it.
    service.blobs[f"{purged}.jpg"] = JPEG
    for photo in (shown, deleted_1, deleted_29, purged):
        service.created[f"{photo}.jpg"] = LONG_AGO
    gone = orphan(service)

    assert sweep(store, blobs, clock) == 1

    assert gone not in service.blobs
    for photo in (shown, deleted_1, deleted_29, purged):
        assert f"{photo}.jpg" in service.blobs


def test_a_photo_added_after_the_listing_but_before_its_blobs_turn_is_not_deleted(
    client: TestClient, service: FakeBlobService, store: FakeStore, blobs: AzurePhotoBlobs, clock: Clock
) -> None:
    first = orphan(service)
    late = str(uuid4())
    orphan(service, name=f"{late}.jpg")

    def add_the_second(_name: str) -> None:
        service.on_delete = None
        sent(client, add(late))

    service.on_delete = add_the_second

    assert sweep(store, blobs, clock) == 1

    assert first not in service.blobs
    assert f"{late}.jpg" in service.blobs


def test_the_sweep_leaves_blobs_not_named_uuid_jpg_alone(
    service: FakeBlobService, store: FakeStore, blobs: AzurePhotoBlobs, clock: Clock
) -> None:
    names = ("notes.txt", "x.jpg", f"{uuid4()}.png", f"a/{uuid4()}.jpg")
    others = [orphan(service, name=name) for name in names]
    gone = orphan(service)

    assert sweep(store, blobs, clock) == 1

    assert gone not in service.blobs
    assert all(name in service.blobs for name in others)


def test_the_sweep_goes_through_a_long_listing(
    service: FakeBlobService, store: FakeStore, blobs: AzurePhotoBlobs, clock: Clock
) -> None:
    for _ in range(photos_module.MOST_SWEPT):
        orphan(service)

    assert sweep(store, blobs, clock) == photos_module.MOST_SWEPT
    assert service.blobs == {}


def test_the_sweep_deletes_nothing_if_the_log_cant_be_read(
    service: FakeBlobService,
    store: FakeStore,
    blobs: AzurePhotoBlobs,
    clock: Clock,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    kept = orphan(service)

    def unreadable(_doc_id: str) -> None:
        raise RuntimeError("Cosmos DB is down")

    monkeypatch.setattr(store.partition("photos"), "read", unreadable)

    assert sweep(store, blobs, clock) == 0
    assert kept in service.blobs


def test_the_sweep_deletes_nothing_if_the_container_cant_be_listed(
    service: FakeBlobService, store: FakeStore, blobs: AzurePhotoBlobs, clock: Clock
) -> None:
    kept = orphan(service)
    service.listing_fails = True

    assert sweep(store, blobs, clock) == 0
    assert kept in service.blobs


def test_the_sweep_deletes_none_and_logs_an_error_if_more_than_50_would_go(
    service: FakeBlobService,
    store: FakeStore,
    blobs: AzurePhotoBlobs,
    clock: Clock,
    caplog: pytest.LogCaptureFixture,
) -> None:
    for _ in range(photos_module.MOST_SWEPT + 1):
        orphan(service)

    assert sweep(store, blobs, clock) == 0

    assert len(service.blobs) == photos_module.MOST_SWEPT + 1
    assert any(record.levelname == "ERROR" for record in caplog.records)


def test_a_phone_s_add_after_its_blob_was_swept_is_refused_as_missing(
    client: TestClient, service: FakeBlobService, store: FakeStore, blobs: AzurePhotoBlobs, clock: Clock
) -> None:
    photo_id = uploaded(service)
    service.created[f"{photo_id}.jpg"] = LONG_AGO
    assert sweep(store, blobs, clock) == 1

    response = send(client, add(photo_id))

    assert response.status_code == 422
    assert response.json()["detail"]["reason"] == "missing"
