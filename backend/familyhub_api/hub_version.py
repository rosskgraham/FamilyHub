"""Which release the Hub is running, as it last reported (#188): one document, in a partition of its own in
the lists container, so /health can say it to anyone checking whether the wall has a change yet."""

from collections.abc import Callable
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, StringConstraints

from familyhub_api.lists import Busy, Clash, Store, Write

HUB = "hub"
_VERSION = "version"

# A release's name, from CI: the date and the run number, such as 2026.11.20.73.
ReleaseName = Annotated[
    str, StringConstraints(pattern=r"^20[0-9]{2}\.(0[1-9]|1[0-2])\.(0[1-9]|[12][0-9]|3[01])\.[0-9]{1,9}$")
]


class ReportedVersion(BaseModel):
    version: ReleaseName


class HubVersion(BaseModel):
    version: str
    reported_at: datetime


class HubVersions:
    def __init__(self, store: Store, clock: Callable[[], datetime]) -> None:
        self._store = store
        self._clock = clock

    def report(self, version: str) -> None:
        """Keeps the version, and that it was reported now, in place of the last one."""
        partition = self._store.partition(HUB)
        stored = partition.read(_VERSION)
        doc = {
            "id": _VERSION,
            "listId": HUB,
            "kind": "hub-version",
            "version": version,
            "reportedAt": self._clock().isoformat(),
        }
        try:
            partition.commit([Write(doc, stored["_etag"] if stored is not None else None)])
        except Clash as clash:
            # Only if two reports come at once. The Hub sends it again later.
            raise Busy from clash

    def last(self) -> HubVersion | None:
        """What was last reported, or None if nothing has been."""
        doc = self._store.partition(HUB).read(_VERSION)
        return HubVersion(version=doc["version"], reported_at=doc["reportedAt"]) if doc is not None else None
