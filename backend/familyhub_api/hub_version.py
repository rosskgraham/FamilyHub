"""Which release the Hub is running, as it last reported (#188): one document, in a partition of its own in
the lists container, so /health can say it to anyone checking whether the wall has a change yet."""

from collections.abc import Callable
from concurrent.futures import Future
from datetime import datetime, timedelta
from threading import Lock, Thread
from typing import Annotated

from pydantic import BaseModel, StringConstraints

from familyhub_api.lists import Busy, Clash, Store, Write

HUB = "hub"
_VERSION = "version"

# How long a version read or reported is remembered. /health needs no sign-in, so without this anyone calling
# it could use up Cosmos DB's free allowance.
REMEMBERED_FOR = timedelta(minutes=1)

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
        # Guards the rest: requests, and the thread reading the store, all use them.
        self._lock = Lock()
        self._remembered: tuple[HubVersion | None, datetime] | None = None
        self._reading: Future[HubVersion | None] | None = None
        self._reports = 0

    def report(self, version: str) -> None:
        """Keeps the version, and that it was reported now, in place of the last one."""
        now = self._clock()
        partition = self._store.partition(HUB)
        stored = partition.read(_VERSION)
        doc = {
            "id": _VERSION,
            "listId": HUB,
            "kind": "hub-version",
            "version": version,
            "reportedAt": now.isoformat(),
        }
        try:
            partition.commit([Write(doc, stored["_etag"] if stored is not None else None)])
        except Clash as clash:
            # Only if two reports come at once. The Hub sends it again later.
            raise Busy from clash
        with self._lock:
            self._reports += 1
            self._remembered = (HubVersion(version=version, reported_at=now), now)

    def last(self) -> "Future[HubVersion | None]":
        """What was last reported, or None if nothing has been. Returns at once: the store is read on a thread
        of its own, connecting included, so the caller chooses how long to wait. There's only ever one read at
        a time, which every caller shares, so a store that hangs holds up one thread, however many ask."""
        with self._lock:
            if self._remembered is not None and self._clock() - self._remembered[1] < REMEMBERED_FOR:
                remembered: Future[HubVersion | None] = Future()
                remembered.set_result(self._remembered[0])
                return remembered
            if self._reading is None:
                reading: Future[HubVersion | None] = Future()
                # Running, so a caller that stops waiting can't cancel it for the others.
                reading.set_running_or_notify_cancel()
                # A daemon, so a read that hangs never keeps the process from stopping.
                Thread(target=self._finish, args=(reading, self._reports), daemon=True).start()
                self._reading = reading
            return self._reading

    def _finish(self, reading: "Future[HubVersion | None]", reports: int) -> None:
        try:
            version = self._read()
        except Exception as error:
            with self._lock:
                self._reading = None
            reading.set_exception(error)
            return
        with self._lock:
            self._reading = None
            # A report made meanwhile is newer than what was read.
            if self._reports == reports:
                self._remembered = (version, self._clock())
        reading.set_result(version)

    def _read(self) -> HubVersion | None:
        doc = self._store.partition(HUB).read(_VERSION)
        return HubVersion(version=doc["version"], reported_at=doc["reportedAt"]) if doc is not None else None
