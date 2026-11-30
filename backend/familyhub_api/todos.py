"""The family's To-dos (#118, slice 6), kept like the Shopping list: changed by operations with ids made on
the device, applied in order with the next sequence number, and logged, in the todos partition of the lists
container (listId todos).

A To-do has its text and, if it has one, a due date: the Household's local date, as YYYY-MM-DD, which the
server only reads to work out a repeat's next date. To-dos are one shared list, not assigned to anyone.
Ticking off, the text, the due date and the repeat are separate fields, so changing one never undoes another;
otherwise the latest to arrive wins. Removing beats anything later: a removed To-do never comes back.

A To-do with a due date can repeat (#119), by one of the presets' rules (repeats.py). A repeating To-do is one
To-do, due on its current occurrence. Ticking it off records that occurrence as done, in the log and, for 10
minutes so a mis-tap can be undone, on the To-do, and moves it to its next date; skip_occurrence moves it on
without counting it done; stop_repeating removes it. Editing its repeat to null ends it after the current
occurrence, which stays as a one-off.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Annotated, Any, Literal, Protocol
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, model_validator

from familyhub_api.lists import (
    ATTEMPTS,
    MOST_OPERATIONS,
    TICKED_OFF_SHOWN_FOR,
    Applied,
    Busy,
    Clash,
    ItemText,
    Write,
)
from familyhub_api.meals import PlanDate
from familyhub_api.repeats import canonical, household_today, next_due

TODOS = "todos"

DueDate = PlanDate
Repeat = Annotated[str, AfterValidator(canonical)]


class _TodoOperation(BaseModel):
    id: UUID
    todo_id: UUID


class AddTodo(_TodoOperation):
    type: Literal["add_todo"]
    text: ItemText
    due: DueDate | None = None
    repeat: Repeat | None = None

    @model_validator(mode="after")
    def _repeats_from_a_due_date(self) -> "AddTodo":
        if self.repeat is not None and self.due is None:
            raise ValueError("a repeat needs a due date")
        return self


class EditTodo(_TodoOperation):
    """Changes the text, the due date, the repeat, or any of them. A due date or repeat sent as null takes
    it off; one left out keeps it. A repeat added to a one-off counts from its due date."""

    type: Literal["edit_todo"]
    text: ItemText | None = None
    due: DueDate | None = None
    repeat: Repeat | None = None

    @model_validator(mode="after")
    def _changes_something(self) -> "EditTodo":
        if self.text is None and not {"due", "repeat"} & self.model_fields_set:
            raise ValueError("an edit needs a text, a due date, a repeat or more")
        if self.repeat is not None and "due" in self.model_fields_set and self.due is None:
            raise ValueError("a repeat needs a due date")
        return self


class TickTodo(_TodoOperation):
    """Ticks off a one-off, or a repeating To-do's current occurrence. An occurrence, if sent, must be the
    current one, so two devices ticking the same occurrence don't tick the next as well."""

    type: Literal["tick"]
    occurrence: DueDate | None = None


class UntickTodo(_TodoOperation):
    type: Literal["untick"]


class RemoveTodo(_TodoOperation):
    type: Literal["remove"]


class SkipOccurrence(_TodoOperation):
    """Moves a repeating To-do to its next date without counting this occurrence done. An occurrence, if
    sent, must be the current one."""

    type: Literal["skip_occurrence"]
    occurrence: DueDate | None = None


class StopRepeating(_TodoOperation):
    """Removes a repeating To-do. It changes nothing on a one-off."""

    type: Literal["stop_repeating"]


TodoOperation = Annotated[
    AddTodo | EditTodo | TickTodo | UntickTodo | RemoveTodo | SkipOccurrence | StopRepeating,
    Field(discriminator="type"),
]


class TodoOperations(BaseModel):
    operations: Annotated[list[TodoOperation], Field(min_length=1, max_length=MOST_OPERATIONS)]


class Todo(BaseModel):
    """A To-do as it is now. A removed To-do is a marker: devices drop it."""

    id: UUID
    text: str
    due: str | None
    # The preset's RRULE, or None for a one-off.
    repeat: str | None
    # A one-off's tick. A repeating To-do is never ticked off: its occurrences are.
    ticked_off: bool
    ticked_off_at: datetime | None
    # A repeating To-do's occurrence just ticked off, and when, shown for 10 minutes.
    done_occurrence: str | None
    done_at: datetime | None
    removed: bool
    # The sequence number of the last operation that changed it.
    seq: int


@dataclass(frozen=True)
class TodosCaughtUp:
    todos: list[Todo]
    # Ask for everything after this next time.
    seq: int


class TodosPartition(Protocol):
    """The todos partition's documents."""

    def read(self, doc_id: str) -> dict[str, Any] | None:
        """The document, with its etag as _etag, or None."""
        ...

    def commit(self, writes: Sequence[Write]) -> None:
        """Writes all of them, or none and raises Clash."""
        ...

    def todos(self, after: int, ticked_off_since: str) -> list[dict[str, Any]]:
        """At least every To-do changed after sequence number after. With after=0, it may leave out removed
        To-dos and those ticked off before ticked_off_since."""
        ...


class TodosStore(Protocol):
    def partition(self, list_id: str) -> TodosPartition: ...


class NoDueDate(Exception):
    """An edit would leave a repeating To-do without a due date."""


def apply_to_todo(todo: Todo | None, operation: TodoOperation, seq: int, now: datetime) -> Todo | None:
    """The To-do's new state at sequence number seq, or None if the operation changes nothing."""
    if isinstance(operation, AddTodo):
        # A To-do id already used, even by a removed To-do, isn't added again.
        if todo is not None:
            return None
        return Todo(
            id=operation.todo_id,
            text=operation.text,
            due=operation.due,
            repeat=operation.repeat,
            ticked_off=False,
            ticked_off_at=None,
            done_occurrence=None,
            done_at=None,
            removed=False,
            seq=seq,
        )
    if todo is None or todo.removed:
        return None
    today = household_today(now)
    if todo.repeat is not None and todo.due is not None:
        match operation:
            case TickTodo() | SkipOccurrence() if operation.occurrence in (None, todo.due):
                done = isinstance(operation, TickTodo)
                return todo.model_copy(
                    update={
                        "due": next_due(todo.repeat, todo.due, today),
                        "done_occurrence": todo.due if done else None,
                        "done_at": now if done else None,
                        "seq": seq,
                    }
                )
            case UntickTodo() if todo.done_occurrence is not None and _done_shown(todo, now):
                return todo.model_copy(
                    update={"due": todo.done_occurrence, "done_occurrence": None, "done_at": None, "seq": seq}
                )
            case RemoveTodo() | StopRepeating():
                return todo.model_copy(update={"removed": True, "seq": seq})
            case EditTodo():
                return _edited(todo, operation, seq, today)
        return None
    match operation:
        case TickTodo() if not todo.ticked_off:
            return todo.model_copy(update={"ticked_off": True, "ticked_off_at": now, "seq": seq})
        case UntickTodo() if todo.ticked_off:
            return todo.model_copy(update={"ticked_off": False, "ticked_off_at": None, "seq": seq})
        case RemoveTodo():
            return todo.model_copy(update={"removed": True, "seq": seq})
        case EditTodo():
            return _edited(todo, operation, seq, today)
    return None


def _edited(todo: Todo, operation: EditTodo, seq: int, today: date) -> Todo | None:
    sent = operation.model_fields_set
    text = operation.text if operation.text is not None else todo.text
    due = operation.due if "due" in sent else todo.due
    repeat = operation.repeat if "repeat" in sent else todo.repeat
    if repeat is not None and due is None:
        # Refused before it's applied (NoDueDate); this keeps a race from making one.
        return None
    if (text, due, repeat) == (todo.text, todo.due, todo.repeat):
        return None
    update: dict[str, Any] = {"text": text, "due": due, "repeat": repeat, "seq": seq}
    if (due, repeat) != (todo.due, todo.repeat):
        # A tick can't be undone across a change of date or repeat.
        update |= {"done_occurrence": None, "done_at": None}
    if repeat is not None and due is not None and todo.ticked_off:
        # A ticked-off one-off given a repeat: that occurrence was done, and it moves on.
        update |= {
            "ticked_off": False,
            "ticked_off_at": None,
            "done_occurrence": due,
            "done_at": todo.ticked_off_at,
            "due": next_due(repeat, due, today),
        }
    return todo.model_copy(update=update)


def _done_shown(todo: Todo, now: datetime) -> bool:
    return todo.done_at is not None and todo.done_at > now - TICKED_OFF_SHOWN_FOR


def shown(todo: Todo, now: datetime) -> bool:
    """Whether a device starting from nothing needs the To-do: not done, or ticked off recently."""
    if todo.removed:
        return False
    if not todo.ticked_off:
        return True
    return todo.ticked_off_at is not None and todo.ticked_off_at > now - TICKED_OFF_SHOWN_FOR


class Todos:
    """Applies operations to the To-dos, and says what changed."""

    def __init__(self, store: TodosStore, clock: Callable[[], datetime] = lambda: datetime.now(UTC)) -> None:
        self._store = store
        self._clock = clock

    def apply(
        self, operations: Sequence[TodoOperation], by: str, changes: list[int] | None = None
    ) -> list[Applied]:
        """Applies the operations in order. by is who sent them: a Member's id, or hub. Before any is applied,
        an edit that would leave a repeating To-do without a due date raises NoDueDate, so a bad batch changes
        nothing. The sequence number of each operation that changed something in this call is added to
        changes as soon as it's saved."""
        partition = self._store.partition(TODOS)
        _check_repeats_keep_due_dates(partition, operations)
        results = []
        for operation in operations:
            applied, fresh = self._apply_one(partition, operation, by)
            if fresh and applied.changed and changes is not None:
                changes.append(applied.seq)
            results.append(applied)
        return results

    def _apply_one(
        self, partition: TodosPartition, operation: TodoOperation, by: str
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
            stored = partition.read(_todo_key(operation.todo_id))
            todo = _todo_from(stored) if stored else None
            new = apply_to_todo(todo, operation, seq, now)
            changed = new is not None

            writes = [
                Write({"id": _COUNTER, "listId": TODOS, "kind": "counter", "seq": seq}, _etag(counter)),
                Write(_operation_doc(operation, seq, now, by, todo, new), None),
            ]
            if new is not None:
                writes.append(Write(_todo_doc(new, stored, now, by), _etag(stored)))
            try:
                partition.commit(writes)
            except Clash:
                continue
            return Applied(id=operation.id, seq=seq, changed=changed), True
        raise Busy

    def changed_since(self, after: int) -> TodosCaughtUp:
        """Every To-do changed after sequence number after. From 0, the To-dos not done, and those ticked off
        in the last 10 minutes. A repeating To-do's done occurrence is there for 10 minutes after its tick."""
        partition = self._store.partition(TODOS)
        now = self._clock()
        # The counter is read first, so nothing written up to it is missed by asking for everything after it.
        counter = partition.read(_COUNTER)
        seq = counter["seq"] if counter is not None else 0
        todos = [_todo_from(doc) for doc in partition.todos(after, _timestamp(now - TICKED_OFF_SHOWN_FOR))]
        return TodosCaughtUp(
            todos=sorted(
                (
                    t
                    if _done_shown(t, now)
                    else t.model_copy(update={"done_occurrence": None, "done_at": None})
                    for t in todos
                    if t.seq > after and (after > 0 or shown(t, now))
                ),
                key=lambda t: t.seq,
            ),
            seq=seq,
        )


def _check_repeats_keep_due_dates(partition: TodosPartition, operations: Sequence[TodoOperation]) -> None:
    """Raises NoDueDate if an edit, not sent before, would leave a repeating To-do without a due date, going
    through the batch in order from what's stored."""
    edits = {
        operation.todo_id
        for operation in operations
        if isinstance(operation, EditTodo) and {"due", "repeat"} & operation.model_fields_set
    }
    # Each To-do's due date and repeat so far, "removed", or "never added".
    known: dict[UUID, tuple[str | None, str | None] | Literal["removed", "never added"]] = {}
    # Only the To-dos whose date or repeat an edit changes need reading.
    for operation in (op for op in operations if op.todo_id in edits):
        if partition.read(_operation_key(operation.id)) is not None:
            continue
        todo_id = operation.todo_id
        if todo_id not in known:
            stored = partition.read(_todo_key(todo_id))
            known[todo_id] = (
                "never added"
                if stored is None
                else "removed"
                if stored["removed"]
                else (stored["due"], stored.get("repeat"))
            )
        state = known[todo_id]
        match operation:
            case AddTodo() if state == "never added":
                known[todo_id] = (operation.due, operation.repeat)
            case RemoveTodo() if isinstance(state, tuple):
                known[todo_id] = "removed"
            case StopRepeating() if isinstance(state, tuple) and state[1] is not None:
                known[todo_id] = "removed"
            case EditTodo() if isinstance(state, tuple):
                sent = operation.model_fields_set
                due = operation.due if "due" in sent else state[0]
                repeat = operation.repeat if "repeat" in sent else state[1]
                if repeat is not None and due is None:
                    raise NoDueDate(todo_id)
                known[todo_id] = (due, repeat)


# Documents in the todos partition: one counter, a To-do per To-do, and the log of operations.
_COUNTER = "counter"


def _todo_key(todo_id: UUID) -> str:
    return f"todo-{todo_id}"


def _operation_key(operation_id: UUID) -> str:
    return f"op-{operation_id}"


def _etag(doc: dict[str, Any] | None) -> str | None:
    return doc["_etag"] if doc is not None else None


def _timestamp(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def _todo_from(doc: dict[str, Any]) -> Todo:
    # To-dos stored before repeats (#119) are one-offs.
    ticked_off_at = doc.get("tickedOffAt")
    done_at = doc.get("doneAt")
    return Todo(
        id=UUID(doc["todoId"]),
        text=doc["text"],
        due=doc["due"],
        repeat=doc.get("repeat"),
        ticked_off=doc["tickedOff"],
        ticked_off_at=datetime.fromisoformat(ticked_off_at) if ticked_off_at else None,
        done_occurrence=doc.get("doneOccurrence"),
        done_at=datetime.fromisoformat(done_at) if done_at else None,
        removed=doc["removed"],
        seq=doc["seq"],
    )


def _todo_doc(todo: Todo, stored: dict[str, Any] | None, now: datetime, by: str) -> dict[str, Any]:
    # Who added it, and when, are kept from the add.
    added = {"addedAt": stored["addedAt"], "addedBy": stored["addedBy"]} if stored else {}
    return {
        "id": _todo_key(todo.id),
        "listId": TODOS,
        "kind": "todo",
        "todoId": str(todo.id),
        "text": todo.text,
        "due": todo.due,
        "repeat": todo.repeat,
        "tickedOff": todo.ticked_off,
        "tickedOffAt": _timestamp(todo.ticked_off_at) if todo.ticked_off_at else None,
        "doneOccurrence": todo.done_occurrence,
        "doneAt": _timestamp(todo.done_at) if todo.done_at else None,
        "removed": todo.removed,
        "seq": todo.seq,
        "addedAt": _timestamp(now),
        "addedBy": by,
    } | added


def _operation_doc(
    operation: TodoOperation, seq: int, now: datetime, by: str, todo: Todo | None, new: Todo | None
) -> dict[str, Any]:
    """The operation in the log, with what it carried. An edit's due date or repeat is kept even when it's
    null, as that took it off. A tick or skip that moved a repeating To-do on keeps the occurrence it was for,
    so how often a To-do was done can be read from the log."""
    moved_on = (
        todo is not None
        and new is not None
        and todo.repeat is not None
        and isinstance(operation, TickTodo | SkipOccurrence)
    )
    return (
        {
            "id": _operation_key(operation.id),
            "listId": TODOS,
            "kind": "op",
            "opId": str(operation.id),
            "seq": seq,
            "changed": new is not None,
            "at": _timestamp(now),
            "sentBy": by,
        }
        | operation.model_dump(mode="json", exclude={"id"}, exclude_unset=True)
        | ({"occurrence": todo.due} if moved_on and todo is not None else {})
    )
