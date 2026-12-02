"""The photos storage account (#143, ADR 0019): a Blob storage account of its own, with shared key off,
reached with the function app's managed identity.

Phones upload straight to it, and the Hub reads from it, with short-lived user-delegation SAS URLs: signed
here with a user delegation key the account gives the managed identity (Storage Blob Data Contributor lets it
ask for one), never with an account key. A user delegation SAS is the one kind of SAS Azure still accepts with
shared key off. Each photo is one blob, <photo id>.jpg, in the photos container.
"""

import os
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any, Protocol
from urllib.parse import urlparse

from azure.core.exceptions import ResourceNotFoundError
from azure.identity import DefaultAzureCredential
from azure.storage.blob import BlobSasPermissions, BlobServiceClient, UserDelegationKey, generate_blob_sas

CONTAINER = "photos"

# How long a phone has to start its upload, and how long the Hub can read a photo from one catch-up.
UPLOAD_MINUTES = 15
READ_MINUTES = 60

# A user delegation key lasts at most 7 days. One is asked for when needed and kept a day, and each SAS is
# signed with it; it's asked for again once it has under 2 hours left, so no SAS outlives its key.
KEY_LIFETIME = timedelta(days=1)
KEY_RENEW_BEFORE = timedelta(hours=2)

# Allows for a phone's clock being a little behind Azure's.
CLOCK_SKEW = timedelta(minutes=5)

# A short timeout, and few retries: a phone or the Hub tries again later anyway.
TIMEOUT_SECONDS = 10


class PhotoBlobs(Protocol):
    """The photos container's blobs."""

    def upload_url(self, name: str, now: datetime) -> str:
        """A URL that can create the blob, and nothing else, for UPLOAD_MINUTES."""
        ...

    def read_url(self, name: str, now: datetime) -> str:
        """A URL that can read the blob, and nothing else, for READ_MINUTES."""
        ...

    def size(self, name: str) -> int | None:
        """The blob's size in bytes, or None if it isn't there."""
        ...

    def head(self, name: str, length: int) -> bytes:
        """The blob's first length bytes, or fewer if it's shorter."""
        ...

    def delete(self, name: str) -> None:
        """Deletes the blob. Fine if it's already gone."""
        ...

    def created_before(self, cutoff: datetime) -> list[str]:
        """The names of every blob in the container created before the cutoff. Raises if it can't list."""
        ...


class AzurePhotoBlobs:
    """The photos container, connecting the first time it's needed, so a problem reaching the account fails
    that request, not the app's start."""

    def __init__(self, account_url: str, connect: Callable[[], Any]) -> None:
        self._account_url = account_url.rstrip("/")
        self._account_name = urlparse(self._account_url).hostname.split(".")[0]  # type: ignore[union-attr]
        self._connect = connect
        self._service: Any = None
        self._key: UserDelegationKey | None = None
        self._key_expires: datetime | None = None

    @classmethod
    def from_environment(cls) -> "AzurePhotoBlobs | None":
        """Signs in with the function app's managed identity. None when PHOTOS_BLOB_URL isn't set, as on the
        PC."""
        account_url = os.environ.get("PHOTOS_BLOB_URL", "").strip()
        if not account_url:
            return None

        def connect() -> BlobServiceClient:
            return BlobServiceClient(
                account_url,
                credential=DefaultAzureCredential(),
                retry_total=1,
                connection_timeout=TIMEOUT_SECONDS,
                read_timeout=TIMEOUT_SECONDS,
            )

        return cls(account_url, connect)

    def _blob_service(self) -> Any:
        if self._service is None:
            self._service = self._connect()
        return self._service

    def _delegation_key(self, now: datetime) -> UserDelegationKey:
        if self._key is None or self._key_expires is None or self._key_expires - now < KEY_RENEW_BEFORE:
            start = now - CLOCK_SKEW
            expires = now + KEY_LIFETIME
            self._key = self._blob_service().get_user_delegation_key(
                key_start_time=start, key_expiry_time=expires
            )
            self._key_expires = expires
        return self._key

    def _sas_url(self, name: str, now: datetime, permission: BlobSasPermissions, minutes: int) -> str:
        token = generate_blob_sas(
            account_name=self._account_name,
            container_name=CONTAINER,
            blob_name=name,
            user_delegation_key=self._delegation_key(now),
            permission=permission,
            start=now - CLOCK_SKEW,
            expiry=now + timedelta(minutes=minutes),
            protocol="https",
        )
        return f"{self._account_url}/{CONTAINER}/{name}?{token}"

    def upload_url(self, name: str, now: datetime) -> str:
        # Create only: it can't overwrite the blob once it's there, read it, or touch any other blob.
        return self._sas_url(name, now, BlobSasPermissions(create=True), UPLOAD_MINUTES)

    def read_url(self, name: str, now: datetime) -> str:
        return self._sas_url(name, now, BlobSasPermissions(read=True), READ_MINUTES)

    def _blob(self, name: str) -> Any:
        return self._blob_service().get_blob_client(container=CONTAINER, blob=name)

    def size(self, name: str) -> int | None:
        try:
            return self._blob(name).get_blob_properties().size
        except ResourceNotFoundError:
            return None

    def head(self, name: str, length: int) -> bytes:
        try:
            return self._blob(name).download_blob(offset=0, length=length).readall()
        except ResourceNotFoundError:
            return b""

    def delete(self, name: str) -> None:
        try:
            self._blob(name).delete_blob()
        except ResourceNotFoundError:
            pass

    def created_before(self, cutoff: datetime) -> list[str]:
        # The SDK's iterator follows the listing's continuation marker, a page of up to 5,000 at a time.
        container = self._blob_service().get_container_client(CONTAINER)
        return [blob.name for blob in container.list_blobs() if blob.creation_time < cutoff]
