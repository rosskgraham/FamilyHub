"""The Household's ideas and bug reports, on the private Azure DevOps board (#115, ADR 0018).

The Hub sends what someone typed on the wall's Ideas tab here, and the backend puts it on the board as a
card in New, tagged from-kids, with who sent it. The Hub sets each card's "me too" count, which shows on the
board card as one "me too: N" tag, and asks where each idea is now. The backend holds the board's token, a
personal access token with Work Items (Read & write) only, from the Key Vault, so the Pi never holds one.

The backend only ever creates cards in New (a new card's first column), and only ever changes or reads cards
tagged from-kids.

Who sent an idea is on the card, which is on the private board. It never goes in the repo.
"""

import base64
import html
import json
import logging
import os
import re
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Any, Literal, Protocol
from urllib.parse import quote

from pydantic import BaseModel, Field, StringConstraints, model_validator

logger = logging.getLogger(__name__)

FROM_KIDS = "from-kids"
ME_TOO = re.compile(r"^me too:\s*\d+$", re.IGNORECASE)
MOST_VOTES = 999

# The board's columns, for a card whose BoardColumn is missing, as it can be once it's off the board.
COLUMN_FOR_STATE = {"New": "Idea", "Active": "Active", "Resolved": "In review", "Closed": "Done"}

# The names the Hub knows the board's columns by (whereItIs in app/src/lib/ideas.ts), for those the board
# calls something else (#182). They're kept apart so the board can change without the Hub, which saves them.
COLUMN_FOR_THE_HUB = {
    "New": "Idea",
    "Develop": "Active",
    "Develop Done": "In review",
    "Test": "In review",
    "Test Pass": "In review",
}

API_VERSION = "7.1"
TIMEOUT_SECONDS = 10
# The most work items one workitemsbatch request takes.
BATCH = 200
# How many times votes are written again when the card changed in between.
TRIES = 3

IdeaText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class NewIdea(BaseModel):
    """An idea or a bug report from the wall. A bug says which part of the Hub it's about."""

    kind: Literal["idea", "bug"]
    text: IdeaText
    sender: Name
    part: Name | None = None

    @model_validator(mode="after")
    def _a_bug_says_where(self) -> "NewIdea":
        if self.kind == "bug" and self.part is None:
            raise ValueError("A bug says which part of the Hub it's about.")
        return self


class Votes(BaseModel):
    count: Annotated[int, Field(ge=0, le=MOST_VOTES)]


class IdeaShown(BaseModel):
    id: int
    column: str
    # When it last changed state, as the board gives it.
    state_changed_at: str


@dataclass(frozen=True)
class WorkItem:
    id: int
    rev: int
    fields: dict[str, Any]


class Board(Protocol):
    """The Azure DevOps board, as far as ideas need it."""

    def create(self, work_item_type: str, fields: dict[str, str]) -> int:
        """Creates a work item with these fields, and gives its id."""
        ...

    def get(self, work_item_id: int) -> WorkItem | None:
        """The work item, or None if there isn't one."""
        ...

    def set_tags(self, work_item_id: int, rev: int, tags: list[str]) -> None:
        """Leaves exactly these tags on the work item, removing any others, if it's still at rev. Raises
        Conflict if it isn't."""
        ...

    def tagged(self, tag: str) -> list[WorkItem]:
        """Every work item in the project with this tag, Removed ones included."""
        ...


class BoardUnavailable(Exception):
    """The board couldn't be reached, or refused the token."""


class Conflict(Exception):
    """The work item changed since it was read."""


class NotFound(Exception):
    """No such card."""


class NotAnIdea(Exception):
    """The card wasn't sent from the Hub, so the backend leaves it alone."""


class Ideas:
    """The rules for ideas on the board, over any Board."""

    def __init__(self, board: Board) -> None:
        self._board = board

    def send(self, idea: NewIdea) -> int:
        """Puts the idea on the board, in New, and gives the card's id."""
        title = " ".join(idea.text.split())
        lines = [title, f"Sent from the Hub by {idea.sender}."]
        if idea.part is not None:
            lines.append(f"Part of the Hub: {idea.part}")
        description = "".join(f"<p>{html.escape(line)}</p>" for line in lines)
        fields = {"System.Title": title, "System.Description": description, "System.Tags": FROM_KIDS}
        if idea.kind == "bug":
            # A Bug shows Repro Steps where a story shows its Description, so it gets both, as board.mjs does.
            fields["Microsoft.VSTS.TCM.ReproSteps"] = description
        return self._board.create("Bug" if idea.kind == "bug" else "User Story", fields)

    def set_votes(self, work_item_id: int, count: int) -> None:
        """Leaves exactly one "me too: N" tag on the card, or none for no votes, keeping its other tags."""
        for _ in range(TRIES):
            item = self._board.get(work_item_id)
            if item is None:
                raise NotFound()
            tags = _tags(item)
            if FROM_KIDS not in (tag.lower() for tag in tags):
                raise NotAnIdea()
            wanted = [tag for tag in tags if not ME_TOO.match(tag)] + ([f"me too: {count}"] if count else [])
            if wanted == tags:
                return
            try:
                self._board.set_tags(work_item_id, item.rev, wanted)
                return
            except Conflict:
                continue
        raise BoardUnavailable("The card kept changing.")

    def list(self) -> list[IdeaShown]:
        """Every from-kids card, with its column as the Hub knows it and when it last changed state, by id."""
        shown = []
        for item in sorted(self._board.tagged(FROM_KIDS), key=lambda item: item.id):
            # The query matches the tag, and this makes sure, so nothing else is ever shown.
            if FROM_KIDS not in (tag.lower() for tag in _tags(item)):
                continue
            state = item.fields.get("System.State", "")
            column = "Removed" if state == "Removed" else item.fields.get("System.BoardColumn") or ""
            shown.append(
                IdeaShown(
                    id=item.id,
                    column=COLUMN_FOR_THE_HUB.get(column, column) or COLUMN_FOR_STATE.get(state, state),
                    state_changed_at=item.fields.get("Microsoft.VSTS.Common.StateChangeDate")
                    or item.fields.get("System.CreatedDate", ""),
                )
            )
        return shown


def _tags(item: WorkItem) -> list[str]:
    return [tag.strip() for tag in str(item.fields.get("System.Tags") or "").split(";") if tag.strip()]


@dataclass(frozen=True)
class BoardSettings:
    organization_url: str
    project: str
    token: str

    @classmethod
    def from_environment(cls) -> "BoardSettings | None":
        """The board's details from the app settings, or None until its token is in the Key Vault (the ideas
        runbook). The token is a Key Vault reference, left as the reference itself while it's unresolved."""
        url = os.environ.get("DEVOPS_ORGANIZATION_URL", "").strip().rstrip("/")
        project = os.environ.get("DEVOPS_PROJECT", "").strip()
        token = os.environ.get("DEVOPS_TOKEN", "").strip()
        if token.startswith("@Microsoft.KeyVault("):
            logger.warning("DEVOPS_TOKEN is an unresolved Key Vault reference.")
            token = ""
        return cls(url, project, token) if url and project and token else None


# Sends a request: method, URL, headers and body, and gives the status and body of the answer.
Transport = Callable[[str, str, dict[str, str], bytes | None], tuple[int, bytes]]


def urllib_transport(method: str, url: str, headers: dict[str, str], body: bytes | None) -> tuple[int, bytes]:
    request = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()
    except (urllib.error.URLError, TimeoutError) as error:
        raise BoardUnavailable(f"Couldn't reach Azure DevOps: {error}") from error


class AzureDevOpsBoard:
    """The board through Azure DevOps' REST API, with the personal access token."""

    def __init__(self, settings: BoardSettings, transport: Transport = urllib_transport) -> None:
        self._base = f"{settings.organization_url}/{quote(settings.project)}/_apis/wit"
        auth = base64.b64encode(f":{settings.token}".encode()).decode()
        self._auth = f"Basic {auth}"
        self._transport = transport

    def create(self, work_item_type: str, fields: dict[str, str]) -> int:
        patch = [{"op": "add", "path": f"/fields/{name}", "value": value} for name, value in fields.items()]
        answer = self._send("POST", f"/workitems/${quote(work_item_type)}", patch, patch=True)
        return int(answer["id"])

    def get(self, work_item_id: int) -> WorkItem | None:
        answer = self._send("GET", f"/workitems/{work_item_id}", missing_ok=True)
        return None if answer is None else _work_item(answer)

    def set_tags(self, work_item_id: int, rev: int, tags: list[str]) -> None:
        # An "add" on System.Tags only adds tags, keeping every old one (AB#127). A "replace" with the whole
        # list, as one "; "-joined string, is what removes them (Work Items - Update, "Update a tag").
        patch = [
            {"op": "test", "path": "/rev", "value": rev},
            {"op": "replace", "path": "/fields/System.Tags", "value": "; ".join(tags)},
        ]
        self._send("PATCH", f"/workitems/{work_item_id}", patch, patch=True)

    def tagged(self, tag: str) -> list[WorkItem]:
        escaped = tag.replace("'", "''")
        query = (
            "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project "
            f"AND [System.Tags] CONTAINS '{escaped}' ORDER BY [System.Id]"
        )
        answer = self._send("POST", "/wiql", {"query": query})
        ids = [int(found["id"]) for found in answer.get("workItems", [])]
        fields = [
            "System.Id",
            "System.WorkItemType",
            "System.State",
            "System.BoardColumn",
            "System.Tags",
            "System.CreatedDate",
            "Microsoft.VSTS.Common.StateChangeDate",
        ]
        items: list[WorkItem] = []
        for start in range(0, len(ids), BATCH):
            batch = self._send(
                "POST", "/workitemsbatch", {"ids": ids[start : start + BATCH], "fields": fields}
            )
            items += [_work_item(found) for found in batch.get("value", [])]
        return items

    def _send(
        self, method: str, path: str, body: Any = None, *, patch: bool = False, missing_ok: bool = False
    ) -> Any:
        headers = {"Authorization": self._auth, "Accept": "application/json"}
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json-patch+json" if patch else "application/json"
            data = json.dumps(body).encode()
        status, answer = self._transport(
            method, f"{self._base}{path}?api-version={API_VERSION}", headers, data
        )
        if status == 404 and missing_ok:
            return None
        if status == 412:
            raise Conflict()
        if status in (401, 403, 203):
            # A refused or expired token can come back as a 203 with a sign-in page rather than a 401.
            logger.warning(
                "Azure DevOps refused the token (%s). It may have expired: the ideas runbook.", status
            )
            raise BoardUnavailable("Azure DevOps refused the token.")
        if not 200 <= status < 300:
            logger.warning("Azure DevOps answered %s to %s %s.", status, method, path)
            raise BoardUnavailable(f"Azure DevOps answered {status}.")
        try:
            return json.loads(answer)
        except ValueError as error:
            raise BoardUnavailable("Azure DevOps didn't answer with JSON.") from error


def _work_item(answer: dict[str, Any]) -> WorkItem:
    return WorkItem(id=int(answer["id"]), rev=int(answer.get("rev", 0)), fields=answer.get("fields", {}))


def board_from_environment() -> Board | None:
    settings = BoardSettings.from_environment()
    return AzureDevOpsBoard(settings) if settings is not None else None
