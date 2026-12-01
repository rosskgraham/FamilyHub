"""Checks the photos on the backend by hand (#143), with a test photo, including what its SAS URLs allow.

    uv run python scripts/photos.py hub list        # signed in as the Hub
    uv run python scripts/photos.py hub check       # uploads, adds, reads back and deletes a test photo

list shows the photos as a device starting from nothing would get them, without their URLs. check asks to
upload a tiny test JPEG with a made-up SHA-256, PUTs it with the upload URL, then checks that a second PUT, a
GET and a PUT to another blob with that URL are all refused. It adds the photo, reads it back with its read
URL, and deletes it, which leaves a deleted marker that the daily timer purges 30 days later, blob and all.

It signs in as scripts/whoami.py does, with the same environment variables.
"""

import hashlib
import json
import sys
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable
from typing import Any, Protocol
from urllib.parse import parse_qs, urlparse, urlunparse

from shopping import Api as ShoppingApi
from whoami import hub_token, member_token, setting

# The smallest file the API takes as a JPEG: it starts with the start-of-image marker.
TEST_JPEG = b"\xff\xd8\xff\xe0" + b"FamilyHub test photo" + b"\xff\xd9"

# Calls the photos account: (method, url, body) to the HTTP status.
BlobCall = Callable[[str, str, bytes | None], int]


class PhotosApi(Protocol):
    def ask_upload(self, body: dict[str, Any]) -> tuple[int, Any]: ...

    def send(self, *operations: dict[str, Any]) -> list[dict[str, Any]]: ...

    def photos(self, after: int = 0) -> dict[str, Any]: ...


class Api(ShoppingApi):
    def ask_upload(self, body: dict[str, Any]) -> tuple[int, Any]:
        return self.call("POST", "/photos/uploads", body)

    def send(self, *operations: dict[str, Any]) -> list[dict[str, Any]]:
        status, body = self.call("POST", "/photos/operations", {"operations": list(operations)})
        if status != 200:
            sys.exit(f"POST photo operations: {status} {body}")
        return body["results"]

    def photos(self, after: int = 0) -> dict[str, Any]:
        status, body = self.call("GET", f"/photos?after={after}")
        if status != 200:
            sys.exit(f"GET photos: {status} {body}")
        return body


def blob_call(method: str, url: str, body: bytes | None) -> int:
    """A PUT creates a block blob, as a phone's upload does."""
    headers = {"x-ms-blob-type": "BlockBlob", "Content-Type": "image/jpeg"} if method == "PUT" else {}
    request = urllib.request.Request(url, body, headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code


def another_blob(url: str) -> str:
    """The same SAS on a different blob name."""
    parsed = urlparse(url)
    return urlunparse(parsed._replace(path=parsed.path.rsplit("/", 1)[0] + f"/{uuid.uuid4()}.jpg"))


def permissions(url: str) -> str:
    """What a SAS URL allows: its sp."""
    return parse_qs(urlparse(url).query).get("sp", [""])[0]


def op(kind: str, **fields: Any) -> dict[str, Any]:
    return {"id": str(uuid.uuid4()), "type": kind} | fields


def check(api: PhotosApi, blobs: BlobCall = blob_call) -> int:
    """Runs through a test photo, saying what it expected and what it got. Returns how many checks failed."""
    failures = 0

    def expect(what: str, ok: bool, got: Any) -> None:
        nonlocal failures
        failures += 0 if ok else 1
        print(f"{'ok  ' if ok else 'FAIL'} {what}" + ("" if ok else f": got {got}"))

    start = api.photos()["seq"]
    print(f"The photos are at {start}.")
    photo_id = str(uuid.uuid4())
    # Made up, so it can never match a real photo's original.
    sha256 = hashlib.sha256(f"FamilyHub test photo {photo_id}".encode()).hexdigest()
    status, upload = api.ask_upload(
        {"photo_id": photo_id, "sha256": sha256, "size": len(TEST_JPEG), "taken_at": "2099-12-31T12:00:00"}
    )
    expect("asking to upload answers a URL", status == 200 and bool(upload.get("url")), (status, upload))
    if status != 200:
        print(f"{failures} failed.")
        return failures
    url = upload["url"]
    expect("the URL is create only", permissions(url) == "c", permissions(url))

    created = blobs("PUT", url, TEST_JPEG)
    expect("a PUT with it creates the blob", created == 201, created)
    again = blobs("PUT", url, TEST_JPEG)
    expect("a second PUT to it is refused", again in (403, 409), again)
    read = blobs("GET", url, None)
    expect("a GET with it is refused", read == 403, read)
    elsewhere = blobs("PUT", another_blob(url), TEST_JPEG)
    expect("a PUT to another blob with it is refused", elsewhere == 403, elsewhere)

    [added] = api.send(op("add", photo_id=photo_id, sha256=sha256, width=1, height=1))
    expect("adding it changed something", added["changed"], added)
    caught_up = api.photos(start)
    photo = next((p for p in caught_up["photos"] if p["id"] == photo_id), {})
    expect("the catch-up has it, with a URL", bool(photo.get("url")), photo)
    if photo.get("url"):
        expect("its URL is read only", permissions(photo["url"]) == "r", permissions(photo["url"]))
        readable = blobs("GET", photo["url"], None)
        expect("its URL reads it", readable == 200, readable)
        overwrite = blobs("PUT", photo["url"], TEST_JPEG)
        expect("its URL can't write it", overwrite == 403, overwrite)
    status, duplicate = api.ask_upload({"photo_id": str(uuid.uuid4()), "sha256": sha256, "size": 100})
    expect("asking to upload the same original again is a 409", status == 409, (status, duplicate))

    api.send(op("delete", photo_id=photo_id))
    after = api.photos(caught_up["seq"])
    gone = next((p for p in after["photos"] if p["id"] == photo_id), {})
    expect("deleted, with no URL", gone.get("deleted") is True and gone.get("url") is None, gone)
    print("All good." if failures == 0 else f"{failures} failed.")
    return failures


def main() -> None:
    who, command = (sys.argv[1:3] + ["", ""])[:2]
    if who not in ("member", "hub") or command not in ("list", "check"):
        sys.exit("Usage: photos.py member|hub list|check")
    tenant_id = setting("FAMILYHUB_ENTRA_TENANT_ID")
    authority = f"https://{setting('FAMILYHUB_ENTRA_SUBDOMAIN')}.ciamlogin.com/{tenant_id}"
    result = (member_token if who == "member" else hub_token)(authority, setting("FAMILYHUB_API_CLIENT_ID"))
    if "access_token" not in result:
        sys.exit(f"Signing in failed: {result.get('error')}: {result.get('error_description')}")
    api = Api(setting("FAMILYHUB_API_URL").rstrip("/"), result["access_token"])
    if command == "list":
        listed = api.photos()
        # The URLs are short-lived secrets in all but name, so they aren't printed.
        for photo in listed["photos"]:
            photo.pop("url", None)
        print(json.dumps(listed, indent=2))
        return
    sys.exit(1 if check(api) else 0)


if __name__ == "__main__":
    main()
