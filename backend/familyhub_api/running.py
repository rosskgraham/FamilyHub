"""Running: athletes, events and results (#215, ADR 0021), kept like the Meals (ADR 0017): changed by
operations with ids made on the device, applied in order with the next sequence number, and logged, in the
running partition of the lists container (listId running).

Three kinds of thing are kept:

- An athlete has a name, and a Member id if they have an account. Athletes can be added and renamed.
- An event has a name, a kind (a time, where lower wins, or a distance, where higher wins), an optional
  spec in free text such as 84cm, and a place (outdoor, indoor or road). Events can be added, and are shared
  by every athlete.
- A result is one athlete's mark at one event: seconds for a time, metres for a distance, on a date, with an
  optional meeting and age group. Results can be added, changed and removed.

Personal bests are never kept: the family app works them out from the results. A date is the Household's
local date as YYYY-MM-DD, which the server never interprets.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Annotated, Any, Literal, Protocol
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, model_validator

from familyhub_api.lists import ATTEMPTS, MOST_OPERATIONS, Applied, Busy, Clash, ItemText, Write

RUNNING = "running"


def _a_date(text: str) -> str:
    """A real date written YYYY-MM-DD, kept as written."""
    if len(text) != 10 or date.fromisoformat(text).isoformat() != text:
        raise ValueError("a date written YYYY-MM-DD")
    return text


ResultDate = Annotated[str, AfterValidator(_a_date)]
# Seconds or metres: more than nothing, and a real number.
Mark = Annotated[float, Field(gt=0, allow_inf_nan=False)]
Kind = Literal["time", "distance"]
Place = Literal["outdoor", "indoor", "road"]


class AddAthlete(BaseModel):
    id: UUID
    type: Literal["add_athlete"]
    athlete_id: UUID
    name: ItemText
    # The Member's id, for an athlete with an account (ADR 0014). Not every athlete has one.
    member_id: ItemText | None = None


class RenameAthlete(BaseModel):
    id: UUID
    type: Literal["rename_athlete"]
    athlete_id: UUID
    name: ItemText


class AddEvent(BaseModel):
    id: UUID
    type: Literal["add_event"]
    event_id: UUID
    name: ItemText
    kind: Kind
    # Free text such as 84cm or 4kg, for events that need one.
    spec: ItemText | None = None
    place: Place


class AddResult(BaseModel):
    id: UUID
    type: Literal["add_result"]
    result_id: UUID
    athlete_id: UUID
    event_id: UUID
    mark: Mark
    date: ResultDate
    meeting: ItemText | None = None
    age_group: ItemText | None = None


class ChangeResult(BaseModel):
    """Replaces the mark, the date, the meeting, the age group, or any of them. The athlete and the event
    of a result stay as they were."""

    id: UUID
    type: Literal["change_result"]
    result_id: UUID
    mark: Mark | None = None
    date: ResultDate | None = None
    meeting: ItemText | None = None
    age_group: ItemText | None = None

    @model_validator(mode="after")
    def _changes_something(self) -> "ChangeResult":
        if self.mark is None and self.date is None and self.meeting is None and self.age_group is None:
            raise ValueError("a change needs a mark, a date, a meeting or an age group")
        return self


class RemoveResult(BaseModel):
    id: UUID
    type: Literal["remove_result"]
    result_id: UUID


RunningOperation = Annotated[
    AddAthlete | RenameAthlete | AddEvent | AddResult | ChangeResult | RemoveResult,
    Field(discriminator="type"),
]


class RunningOperations(BaseModel):
    operations: Annotated[list[RunningOperation], Field(min_length=1, max_length=MOST_OPERATIONS)]


class Athlete(BaseModel):
    id: UUID
    name: str
    member_id: str | None
    # The sequence number of the last operation that changed it.
    seq: int


class Event(BaseModel):
    id: UUID
    name: str
    kind: Kind
    spec: str | None
    place: Place
    seq: int


class Result(BaseModel):
    """A result as it is now. A removed result is a marker: devices drop it."""

    id: UUID
    athlete_id: UUID
    event_id: UUID
    mark: float
    date: str
    meeting: str | None
    age_group: str | None
    removed: bool
    seq: int


@dataclass(frozen=True)
class RunningCaughtUp:
    athletes: list[Athlete]
    events: list[Event]
    results: list[Result]
    # Ask for everything after this next time.
    seq: int


class Unknown(Exception):
    """A result named an athlete or an event that was never added."""


class UnknownAthlete(Unknown):
    def __init__(self, athlete_id: UUID) -> None:
        super().__init__(f"No athlete {athlete_id} has been added.")
        self.athlete_id = athlete_id


class UnknownEvent(Unknown):
    def __init__(self, event_id: UUID) -> None:
        super().__init__(f"No event {event_id} has been added.")
        self.event_id = event_id


class RunningPartition(Protocol):
    """The running partition's documents."""

    def read(self, doc_id: str) -> dict[str, Any] | None:
        """The document, with its etag as _etag, or None."""
        ...

    def commit(self, writes: Sequence[Write]) -> None:
        """Writes all of them, or none and raises Clash."""
        ...

    def changed(self, kind: str, after: int) -> list[dict[str, Any]]:
        """At least every document of the kind changed after sequence number after."""
        ...


class RunningStore(Protocol):
    def partition(self, list_id: str) -> RunningPartition: ...


def apply_to_athlete(
    athlete: Athlete | None, operation: AddAthlete | RenameAthlete, seq: int
) -> Athlete | None:
    """The athlete's new state at sequence number seq, or None if the operation changes nothing."""
    if isinstance(operation, AddAthlete):
        # An athlete id already used isn't added again.
        if athlete is not None:
            return None
        return Athlete(id=operation.athlete_id, name=operation.name, member_id=operation.member_id, seq=seq)
    if athlete is None or athlete.name == operation.name:
        return None
    return athlete.model_copy(update={"name": operation.name, "seq": seq})


def apply_to_event(event: Event | None, operation: AddEvent, seq: int) -> Event | None:
    """The new event at sequence number seq, or None if its id is already used: events are only added."""
    if event is not None:
        return None
    return Event(
        id=operation.event_id,
        name=operation.name,
        kind=operation.kind,
        spec=operation.spec,
        place=operation.place,
        seq=seq,
    )


def apply_to_result(
    result: Result | None, operation: AddResult | ChangeResult | RemoveResult, seq: int
) -> Result | None:
    """The result's new state at sequence number seq, or None if the operation changes nothing."""
    if isinstance(operation, AddResult):
        # A result id already used, even by a removed result, isn't added again.
        if result is not None:
            return None
        return Result(
            id=operation.result_id,
            athlete_id=operation.athlete_id,
            event_id=operation.event_id,
            mark=operation.mark,
            date=operation.date,
            meeting=operation.meeting,
            age_group=operation.age_group,
            removed=False,
            seq=seq,
        )
    if result is None or result.removed:
        return None
    if isinstance(operation, RemoveResult):
        return result.model_copy(update={"removed": True, "seq": seq})
    # Only what the change names is replaced.
    wanted = operation.model_dump(include={"mark", "date", "meeting", "age_group"}, exclude_none=True)
    if all(getattr(result, field) == value for field, value in wanted.items()):
        return None
    return result.model_copy(update=wanted | {"seq": seq})


class Running:
    """Applies operations to the athletes, events and results, and says what changed."""

    def __init__(
        self, store: RunningStore, clock: Callable[[], datetime] = lambda: datetime.now(UTC)
    ) -> None:
        self._store = store
        self._clock = clock

    def apply(
        self, operations: Sequence[RunningOperation], by: str, changes: list[int] | None = None
    ) -> list[Applied]:
        """Applies the operations in order. by is who sent them: a Member's id, or hub. Before any is applied,
        a result naming an athlete or event that was never added, here or earlier in the batch, raises
        UnknownAthlete or UnknownEvent, so a bad batch changes nothing. The sequence number of each operation
        that changed something in this call is added to changes as soon as it's saved."""
        partition = self._store.partition(RUNNING)
        athletes = {op.athlete_id for op in operations if isinstance(op, AddAthlete)}
        events = {op.event_id for op in operations if isinstance(op, AddEvent)}
        for op in operations:
            if isinstance(op, AddResult):
                if op.athlete_id not in athletes and partition.read(_athlete_key(op.athlete_id)) is None:
                    raise UnknownAthlete(op.athlete_id)
                if op.event_id not in events and partition.read(_event_key(op.event_id)) is None:
                    raise UnknownEvent(op.event_id)
        results = []
        for operation in operations:
            applied, fresh = self._apply_one(partition, operation, by)
            if fresh and applied.changed and changes is not None:
                changes.append(applied.seq)
            results.append(applied)
        return results

    def _apply_one(
        self, partition: RunningPartition, operation: RunningOperation, by: str
    ) -> tuple[Applied, bool]:
        """What happened, and whether it happened now rather than when the operation was first sent."""
        for _ in range(ATTEMPTS):
            # Sent before: the same answer as the first time.
            logged = partition.read(_operation_key(operation.id))
            if logged is not None:
                return Applied(id=operation.id, seq=logged["seq"], changed=logged["changed"]), False

            counter = partition.read(_COUNTER)
            seq = (counter["seq"] if counter is not None else 0) + 1
            now = self._clock()
            # Which document the operation changes, and what it becomes.
            if isinstance(operation, AddAthlete | RenameAthlete):
                key = _athlete_key(operation.athlete_id)
                stored = partition.read(key)
                new_athlete = apply_to_athlete(_athlete_from(stored) if stored else None, operation, seq)
                changed = new_athlete is not None
                new_doc = _athlete_doc(new_athlete, stored, now, by) if new_athlete is not None else None
            elif isinstance(operation, AddEvent):
                key = _event_key(operation.event_id)
                stored = partition.read(key)
                new_event = apply_to_event(_event_from(stored) if stored else None, operation, seq)
                changed = new_event is not None
                new_doc = _event_doc(new_event, stored, now, by) if new_event is not None else None
            else:
                key = _result_key(operation.result_id)
                stored = partition.read(key)
                new_result = apply_to_result(_result_from(stored) if stored else None, operation, seq)
                changed = new_result is not None
                new_doc = _result_doc(new_result, stored, now, by) if new_result is not None else None

            writes = [
                Write({"id": _COUNTER, "listId": RUNNING, "kind": "counter", "seq": seq}, _etag(counter)),
                Write(_operation_doc(operation, seq, now, by, changed), None),
            ]
            if new_doc is not None:
                writes.append(Write(new_doc, _etag(stored)))
            try:
                partition.commit(writes)
            except Clash:
                continue
            return Applied(id=operation.id, seq=seq, changed=changed), True
        raise Busy

    def changed_since(self, after: int) -> RunningCaughtUp:
        """Every athlete, event and result changed after sequence number after. From 0, the results not
        removed."""
        partition = self._store.partition(RUNNING)
        # The counter is read first, so nothing written up to it is missed by asking for everything after it.
        counter = partition.read(_COUNTER)
        seq = counter["seq"] if counter is not None else 0
        athletes = [_athlete_from(doc) for doc in partition.changed("athlete", after)]
        events = [_event_from(doc) for doc in partition.changed("event", after)]
        results = [_result_from(doc) for doc in partition.changed("result", after)]
        return RunningCaughtUp(
            athletes=sorted((a for a in athletes if a.seq > after), key=lambda a: a.seq),
            events=sorted((e for e in events if e.seq > after), key=lambda e: e.seq),
            results=sorted(
                (r for r in results if r.seq > after and (after > 0 or not r.removed)), key=lambda r: r.seq
            ),
            seq=seq,
        )


# Documents in the running partition: one counter, a document per athlete, event and result, and the log of
# operations.
_COUNTER = "counter"


def _athlete_key(athlete_id: UUID) -> str:
    return f"athlete-{athlete_id}"


def _event_key(event_id: UUID) -> str:
    return f"event-{event_id}"


def _result_key(result_id: UUID) -> str:
    return f"result-{result_id}"


def _operation_key(operation_id: UUID) -> str:
    return f"op-{operation_id}"


def _etag(doc: dict[str, Any] | None) -> str | None:
    return doc["_etag"] if doc is not None else None


def _timestamp(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def _added(stored: dict[str, Any] | None) -> dict[str, Any]:
    # Who added it, and when, are kept from the add.
    return {"addedAt": stored["addedAt"], "addedBy": stored["addedBy"]} if stored else {}


def _athlete_from(doc: dict[str, Any]) -> Athlete:
    return Athlete(id=UUID(doc["athleteId"]), name=doc["name"], member_id=doc["memberId"], seq=doc["seq"])


def _athlete_doc(athlete: Athlete, stored: dict[str, Any] | None, now: datetime, by: str) -> dict[str, Any]:
    return {
        "id": _athlete_key(athlete.id),
        "listId": RUNNING,
        "kind": "athlete",
        "athleteId": str(athlete.id),
        "name": athlete.name,
        "memberId": athlete.member_id,
        "seq": athlete.seq,
        "addedAt": _timestamp(now),
        "addedBy": by,
    } | _added(stored)


def _event_from(doc: dict[str, Any]) -> Event:
    return Event(
        id=UUID(doc["eventId"]),
        name=doc["name"],
        kind=doc["eventKind"],
        spec=doc["spec"],
        place=doc["place"],
        seq=doc["seq"],
    )


def _event_doc(event: Event, stored: dict[str, Any] | None, now: datetime, by: str) -> dict[str, Any]:
    return {
        "id": _event_key(event.id),
        "listId": RUNNING,
        "kind": "event",
        "eventId": str(event.id),
        "name": event.name,
        # Not called kind here: that field says what sort of document this is.
        "eventKind": event.kind,
        "spec": event.spec,
        "place": event.place,
        "seq": event.seq,
        "addedAt": _timestamp(now),
        "addedBy": by,
    } | _added(stored)


def _result_from(doc: dict[str, Any]) -> Result:
    return Result(
        id=UUID(doc["resultId"]),
        athlete_id=UUID(doc["athleteId"]),
        event_id=UUID(doc["eventId"]),
        mark=doc["mark"],
        date=doc["date"],
        meeting=doc["meeting"],
        age_group=doc["ageGroup"],
        removed=doc["removed"],
        seq=doc["seq"],
    )


def _result_doc(result: Result, stored: dict[str, Any] | None, now: datetime, by: str) -> dict[str, Any]:
    return {
        "id": _result_key(result.id),
        "listId": RUNNING,
        "kind": "result",
        "resultId": str(result.id),
        "athleteId": str(result.athlete_id),
        "eventId": str(result.event_id),
        "mark": result.mark,
        "date": result.date,
        "meeting": result.meeting,
        "ageGroup": result.age_group,
        "removed": result.removed,
        "seq": result.seq,
        "addedAt": _timestamp(now),
        "addedBy": by,
    } | _added(stored)


def _operation_doc(
    operation: RunningOperation, seq: int, now: datetime, by: str, changed: bool
) -> dict[str, Any]:
    """The operation in the log, with what it carried."""
    carried = operation.model_dump(mode="json", exclude={"id"}, exclude_none=True)
    # An event's kind would hide that this document is an operation, so the log calls it eventKind, as the
    # event's own document does.
    if "kind" in carried:
        carried["eventKind"] = carried.pop("kind")
    return {
        "id": _operation_key(operation.id),
        "listId": RUNNING,
        "kind": "op",
        "opId": str(operation.id),
        "seq": seq,
        "changed": changed,
        "at": _timestamp(now),
        "sentBy": by,
    } | carried
