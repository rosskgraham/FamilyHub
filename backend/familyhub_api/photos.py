"""Photos from the Household's phones (#143, ADR 0019), kept like the meals (ADR 0017): changed by operations
with ids made on the device, applied in order with the next sequence number, and logged, in the photos
partition of the lists container (listId photos). The photos themselves are blobs in a storage account of
their own (photo_blobs.py).

A phone asks to upload a photo with the id it made and the SHA-256 of the original, and gets a URL that can
create that one blob for 15 minutes. Once it's uploaded, the phone sends add, which checks the blob is there,
at most 3 MB and a JPEG (the phone always uploads a JPEG display copy), and deletes it otherwise. Delete and
restore follow. A photo deleted more than 30 days ago is purged by a daily timer: its blob removed, and its
document marked purged, so devices drop it. A purged photo is gone for good.

The SHA-256 is of the original, before the phone made its display copy, so the same photo shared twice is
caught even though no two display copies are the same. The server can't check it, only compare it.
"""

import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal, Protocol
from uuid import UUID, uuid4, uuid5

from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from familyhub_api.lists import ATTEMPTS, MOST_OPERATIONS, Applied, Busy, Clash, Write
from familyhub_api.photo_blobs import UPLOAD_MINUTES, PhotoBlobs

logger = logging.getLogger(__name__)

PHOTOS = "photos"

# The most photos kept, deleted ones counting until they're purged: about 2.5 GB, about 4p a month (Ross's
# approval, 1 December 2026, ADR 0019). Past it, uploads are refused.
MOST_PHOTOS = 5000

# The biggest photo accepted. The phone's display copies, 1920 px on the long side, are well under it.
MOST_BYTES = 3 * 1024 * 1024

# How long a deleted photo can be restored before it's gone for good.
KEPT_AFTER_DELETING = timedelta(days=30)

# An upload with no photo in the log is swept after a week (the family app only sends when it's open, so a
# queued add can wait days), and a sweep that would delete more than MOST_SWEPT blobs deletes none: that many
# orphans means a bug, and the photos account has no soft delete.
ORPHAN_GRACE = timedelta(days=7)
MOST_SWEPT = 50

# Every JPEG starts with these: the start-of-image marker and the next marker's first byte.
JPEG_START = b"\xff\xd8\xff"

# The purge's operation ids are made from the photo's id, so a purge that's run again logs nothing new.
_PURGE_IDS = UUID("5f0d2b8e-7c41-4f7e-9a51-1c43b0e6d7a2")


def _a_time(text: str) -> str:
    """A date and time as ISO 8601, kept as written: a phone's EXIF date has no time zone."""
    datetime.fromisoformat(text)
    return text


Sha256 = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
TakenAt = Annotated[str, StringConstraints(max_length=40), AfterValidator(_a_time)]
Pixels = Annotated[int, Field(ge=1, le=20000)]


class UploadRequest(BaseModel):
    photo_id: UUID
    # Of the original, as lowercase hex.
    sha256: Sha256
    # Of the display copy to be uploaded, in bytes.
    size: Annotated[int, Field(ge=1)]
    taken_at: TakenAt | None = None


class AddPhoto(BaseModel):
    id: UUID
    type: Literal["add"]
    photo_id: UUID
    sha256: Sha256
    taken_at: TakenAt | None = None
    width: Pixels
    height: Pixels


class DeletePhoto(BaseModel):
    id: UUID
    type: Literal["delete"]
    photo_id: UUID


class RestorePhoto(BaseModel):
    id: UUID
    type: Literal["restore"]
    photo_id: UUID


class _Purge(BaseModel):
    """Made by the timer, never sent by a device."""

    id: UUID
    type: Literal["purge"]
    photo_id: UUID


PhotoOperation = Annotated[AddPhoto | DeletePhoto | RestorePhoto, Field(discriminator="type")]


class PhotoOperations(BaseModel):
    operations: Annotated[list[PhotoOperation], Field(min_length=1, max_length=MOST_OPERATIONS)]


class Photo(BaseModel):
    """A photo as it is now. A deleted one can be restored until it's purged; a purged one is a marker that
    devices drop. Only a photo that isn't deleted has a URL."""

    id: UUID
    sha256: str
    taken_at: str | None
    width: int
    height: int
    added_by: str
    added_at: str
    deleted: bool
    deleted_at: str | None
    purged: bool
    # The sequence number of the last operation that changed it.
    seq: int
    # Reads the photo for an hour.
    url: str | None = None


class Upload(BaseModel):
    """Where to upload a photo: a URL that can create its blob until expires_at. Or, if the photo was
    deleted and is now restored, the restored photo's id and no URL."""

    photo_id: UUID
    url: str | None
    expires_at: datetime | None
    restored: bool


@dataclass(frozen=True)
class PhotosCaughtUp:
    photos: list[Photo]
    # Ask for everything after this next time.
    seq: int


class Duplicate(Exception):
    """The photo is already there: the same original, or the same id."""

    def __init__(self, photo_id: UUID) -> None:
        super().__init__(f"That photo is already in FamilyHub, as {photo_id}.")
        self.photo_id = photo_id


class TooMany(Exception):
    def __init__(self) -> None:
        super().__init__(
            f"FamilyHub already keeps {MOST_PHOTOS:,} photos, the most it can. Delete some to add more: a "
            "deleted photo counts until it's gone for good, 30 days later."
        )


class BadPhoto(Exception):
    """The uploaded blob can't be added: it's missing, too big, or not a JPEG. code is the reason for the
    phone: "missing" (upload it again), "too_big" or "not_a_jpeg"."""

    def __init__(self, photo_id: UUID, reason: str, code: str = "not_a_jpeg") -> None:
        super().__init__(f"Photo {photo_id} can't be added: {reason}.")
        self.photo_id = photo_id
        self.code = code


class TooBig(BadPhoto):
    """Asked to upload a photo over MOST_BYTES."""


class PhotosPartition(Protocol):
    """The photos partition's documents."""

    def read(self, doc_id: str) -> dict[str, Any] | None:
        """The document, with its etag as _etag, or None."""
        ...

    def commit(self, writes: Sequence[Write]) -> None:
        """Writes all of them, or none and raises Clash."""
        ...

    def changed(self, kind: str, after: int) -> list[dict[str, Any]]:
        """At least every document of the kind changed after sequence number after."""
        ...

    def deleted_before(self, before: str) -> list[dict[str, Any]]:
        """At least every photo deleted before the timestamp and not purged."""
        ...


class PhotosStore(Protocol):
    def partition(self, list_id: str) -> PhotosPartition: ...


def blob_name(photo_id: UUID) -> str:
    return f"{photo_id}.jpg"


class Photos:
    """Hands out upload URLs, applies operations to the photos, says what changed, and purges."""

    def __init__(
        self, store: PhotosStore, blobs: PhotoBlobs, clock: Callable[[], datetime] = lambda: datetime.now(UTC)
    ) -> None:
        self._store = store
        self._blobs = blobs
        self._clock = clock

    def request_upload(self, request: UploadRequest, by: str, changes: list[int] | None = None) -> Upload:
        """A URL to upload the photo to. A photo already there raises Duplicate, but a deleted one with the
        same original is restored instead. Raises TooMany once MOST_PHOTOS aren't purged, and BadPhoto for
        one over MOST_BYTES."""
        if request.size > MOST_BYTES:
            raise TooBig(request.photo_id, "it's over 3 MB", "too_big")
        partition = self._store.partition(PHOTOS)
        same = self._same_original(partition, request.sha256)
        if same is not None:
            if same["deletedAt"] is None:
                raise Duplicate(UUID(same["photoId"]))
            existing = UUID(same["photoId"])
            self.apply([RestorePhoto(id=uuid4(), type="restore", photo_id=existing)], by, changes)
            return Upload(photo_id=existing, url=None, expires_at=None, restored=True)
        if partition.read(_photo_key(request.photo_id)) is not None:
            raise Duplicate(request.photo_id)
        if _held(partition.read(_COUNTER)) >= MOST_PHOTOS:
            raise TooMany
        now = self._clock()
        return Upload(
            photo_id=request.photo_id,
            url=self._blobs.upload_url(blob_name(request.photo_id), now),
            expires_at=now + timedelta(minutes=UPLOAD_MINUTES),
            restored=False,
        )

    def apply(
        self,
        operations: Sequence[AddPhoto | DeletePhoto | RestorePhoto],
        by: str,
        changes: list[int] | None = None,
    ) -> list[Applied]:
        """Applies the operations in order. by is who sent them: a Member's id, or hub. Before any is applied,
        each new add is checked, and if one fails, its blob is deleted and it raises, so a bad batch changes
        nothing: BadPhoto if the blob is missing, too big or not a JPEG, Duplicate if its original is already
        there, and TooMany if the adds would take it past MOST_PHOTOS. The sequence number of each operation
        that changed something in this call is added to changes as soon as it's saved."""
        partition = self._store.partition(PHOTOS)
        self._check_adds(partition, operations)
        results = []
        for operation in operations:
            applied, fresh = self._apply_one(partition, operation, by)
            if fresh and applied.changed and changes is not None:
                changes.append(applied.seq)
            results.append(applied)
        return results

    def _check_adds(
        self, partition: PhotosPartition, operations: Sequence[AddPhoto | DeletePhoto | RestorePhoto]
    ) -> None:
        new: list[AddPhoto] = []
        for op in operations:
            if not isinstance(op, AddPhoto) or any(earlier.photo_id == op.photo_id for earlier in new):
                continue
            if partition.read(_operation_key(op.id)) is not None:
                continue
            if partition.read(_photo_key(op.photo_id)) is not None:
                continue
            new.append(op)
        held = _held(partition.read(_COUNTER))
        for count, op in enumerate(new, start=1):
            name = blob_name(op.photo_id)
            try:
                same = self._same_original(partition, op.sha256)
                if same is not None:
                    raise Duplicate(UUID(same["photoId"]))
                if held + count > MOST_PHOTOS:
                    raise TooMany
                size = self._blobs.size(name)
                if size is None:
                    raise BadPhoto(op.photo_id, "it's missing: upload it first", "missing")
                if size > MOST_BYTES:
                    raise BadPhoto(op.photo_id, "it's too big, over 3 MB", "too_big")
                if self._blobs.head(name, len(JPEG_START)) != JPEG_START:
                    raise BadPhoto(op.photo_id, "it's not a JPEG")
            except (Duplicate, TooMany, BadPhoto):
                # Otherwise the blob would stay, unseen, and the phone couldn't upload to that name again.
                self._blobs.delete(name)
                raise

    def _same_original(self, partition: PhotosPartition, sha256: str) -> dict[str, Any] | None:
        """The photo with this original, unless it's purged."""
        marker = partition.read(_hash_key(sha256))
        if marker is None:
            return None
        photo = partition.read(_photo_key(UUID(marker["photoId"])))
        return photo if photo is not None and not photo["purged"] else None

    def _apply_one(
        self, partition: PhotosPartition, operation: AddPhoto | DeletePhoto | RestorePhoto | _Purge, by: str
    ) -> tuple[Applied, bool]:
        """What happened, and whether it happened now rather than when the operation was first sent."""
        for _ in range(ATTEMPTS):
            # Sent before: the same answer as the first time.
            logged = partition.read(_operation_key(operation.id))
            if logged is not None:
                return Applied(id=operation.id, seq=logged["seq"], changed=logged["changed"]), False

            counter = partition.read(_COUNTER)
            seq = (counter["seq"] if counter is not None else 0) + 1
            held = _held(counter)
            now = self._clock()
            stored = partition.read(_photo_key(operation.photo_id))
            writes: list[Write] = []
            new_doc: dict[str, Any] | None = None
            if isinstance(operation, AddPhoto):
                if stored is None:
                    same = self._same_original(partition, operation.sha256)
                    if same is not None:
                        # Another request added the same original since the batch was checked.
                        raise Duplicate(UUID(same["photoId"]))
                    new_doc = _new_photo_doc(operation, seq, now, by)
                    marker = partition.read(_hash_key(operation.sha256))
                    writes.append(
                        Write(
                            {"id": _hash_key(operation.sha256), "listId": PHOTOS, "kind": "hash"}
                            | {"photoId": str(operation.photo_id)},
                            _etag(marker),
                        )
                    )
                    held += 1
            elif stored is not None and not stored["purged"]:
                deleted = stored["deletedAt"] is not None
                if isinstance(operation, DeletePhoto) and not deleted:
                    new_doc = stored | {"deletedAt": _timestamp(now), "deletedBy": by, "seq": seq}
                elif isinstance(operation, RestorePhoto) and deleted:
                    new_doc = stored | {"deletedAt": None, "deletedBy": None, "seq": seq}
                elif isinstance(operation, _Purge) and deleted:
                    new_doc = stored | {"purged": True, "seq": seq}
                    held -= 1
            changed = new_doc is not None
            writes = [
                Write(
                    {"id": _COUNTER, "listId": PHOTOS, "kind": "counter", "seq": seq, "held": held},
                    _etag(counter),
                ),
                Write(_operation_doc(operation, seq, now, by, changed), None),
                *writes,
            ]
            if new_doc is not None:
                writes.append(Write(new_doc, _etag(stored)))
            try:
                partition.commit(writes)
            except Clash:
                continue
            return Applied(id=operation.id, seq=seq, changed=changed), True
        raise Busy

    def changed_since(self, after: int) -> PhotosCaughtUp:
        """Every photo changed after sequence number after, each one not deleted with a URL to read it for an
        hour. From 0, only the photos not deleted."""
        partition = self._store.partition(PHOTOS)
        # The counter is read first, so nothing written up to it is missed by asking for everything after it.
        counter = partition.read(_COUNTER)
        seq = counter["seq"] if counter is not None else 0
        now = self._clock()
        found = [
            _photo_from(doc)
            for doc in partition.changed("photo", after)
            if doc["seq"] > after and (after > 0 or doc["deletedAt"] is None)
        ]
        shown = [
            photo.model_copy(update={"url": self._blobs.read_url(blob_name(photo.id), now)})
            if not photo.deleted
            else photo
            for photo in sorted(found, key=lambda p: p.seq)
        ]
        return PhotosCaughtUp(photos=shown, seq=seq)

    def purge(self, changes: list[int] | None = None) -> int:
        """Removes the blob of every photo deleted more than KEPT_AFTER_DELETING ago, and marks it purged.
        How many were purged. The blob goes first, so a purge that fails partway is finished next time."""
        partition = self._store.partition(PHOTOS)
        before = _timestamp(self._clock() - KEPT_AFTER_DELETING)
        purged = 0
        for doc in partition.deleted_before(before):
            if doc["purged"] or doc["deletedAt"] is None or doc["deletedAt"] >= before:
                continue
            photo_id = UUID(doc["photoId"])
            self._blobs.delete(blob_name(photo_id))
            operation = _Purge(id=uuid5(_PURGE_IDS, str(photo_id)), type="purge", photo_id=photo_id)
            applied, fresh = self._apply_one(partition, operation, "timer")
            if fresh and applied.changed:
                purged += 1
                if changes is not None:
                    changes.append(applied.seq)
        return purged

    def sweep_orphans(self) -> int:
        """Deletes each <uuid>.jpg blob older than ORPHAN_GRACE with no photo document in any state (shown,
        deleted, or purged). How many were deleted. If the container or the log can't be read, or more than
        MOST_SWEPT would go, none are."""
        partition = self._store.partition(PHOTOS)
        cutoff = self._clock() - ORPHAN_GRACE
        try:
            # The log is read after the listing, so a photo added during the listing is seen.
            candidates = [
                name
                for name in self._blobs.created_before(cutoff)
                if (photo_id := _photo_id_of(name)) is not None
                and partition.read(_photo_key(photo_id)) is None
            ]
        except Exception:
            logger.exception(
                "The photos sweep couldn't read the container or the log, so it deleted nothing."
            )
            return 0
        if len(candidates) > MOST_SWEPT:
            logger.error(
                "The photos sweep found %s uploads with no photo, more than %s, so it deleted none.",
                len(candidates),
                MOST_SWEPT,
            )
            return 0
        swept = 0
        for name in candidates:
            try:
                # Again, just before deleting: the photo may have been added since.
                if partition.read(_photo_key(UUID(name.removesuffix(".jpg")))) is not None:
                    continue
                self._blobs.delete(name)
            except Exception:
                logger.exception("The photos sweep stopped at %s.", name)
                break
            swept += 1
        return swept


def _photo_id_of(name: str) -> UUID | None:
    """The photo id of a blob named <uuid>.jpg, or None for any other name."""
    try:
        photo_id = UUID(name.removesuffix(".jpg"))
    except ValueError:
        return None
    return photo_id if name == blob_name(photo_id) else None


# Documents in the photos partition: one counter (with how many photos aren't purged), a photo per photo, a
# marker per original's SHA-256 naming its photo, and the log of operations.
_COUNTER = "counter"


def _photo_key(photo_id: UUID) -> str:
    return f"photo-{photo_id}"


def _hash_key(sha256: str) -> str:
    return f"hash-{sha256}"


def _operation_key(operation_id: UUID) -> str:
    return f"op-{operation_id}"


def _held(counter: dict[str, Any] | None) -> int:
    return counter.get("held", 0) if counter is not None else 0


def _etag(doc: dict[str, Any] | None) -> str | None:
    return doc["_etag"] if doc is not None else None


def _timestamp(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def _shown_time(stamp: str | None) -> str | None:
    """A stored timestamp to the second, as devices are shown it."""
    return f"{stamp[:19]}Z" if stamp is not None else None


def _new_photo_doc(operation: AddPhoto, seq: int, now: datetime, by: str) -> dict[str, Any]:
    return {
        "id": _photo_key(operation.photo_id),
        "listId": PHOTOS,
        "kind": "photo",
        "photoId": str(operation.photo_id),
        "sha256": operation.sha256,
        "takenAt": operation.taken_at,
        "width": operation.width,
        "height": operation.height,
        "addedAt": _timestamp(now),
        "addedBy": by,
        "deletedAt": None,
        "deletedBy": None,
        "purged": False,
        "seq": seq,
    }


def _photo_from(doc: dict[str, Any]) -> Photo:
    return Photo(
        id=UUID(doc["photoId"]),
        sha256=doc["sha256"],
        taken_at=doc["takenAt"],
        width=doc["width"],
        height=doc["height"],
        added_by=doc["addedBy"],
        added_at=_shown_time(doc["addedAt"]) or "",
        deleted=doc["deletedAt"] is not None,
        deleted_at=_shown_time(doc["deletedAt"]),
        purged=doc["purged"],
        seq=doc["seq"],
    )


def _operation_doc(
    operation: AddPhoto | DeletePhoto | RestorePhoto | _Purge, seq: int, now: datetime, by: str, changed: bool
) -> dict[str, Any]:
    """The operation in the log, with what it carried."""
    return {
        "id": _operation_key(operation.id),
        "listId": PHOTOS,
        "kind": "op",
        "opId": str(operation.id),
        "seq": seq,
        "changed": changed,
        "at": _timestamp(now),
        "sentBy": by,
    } | operation.model_dump(mode="json", exclude={"id"}, exclude_none=True)
