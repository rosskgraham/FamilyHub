"""The Household's ideas and bug reports on the board (#115), through the API, with Azure DevOps faked.

Nothing here reaches the real board: FakeAzureDevOps stands in for Azure DevOps' REST API behind the real
adapter, and the adapter's own tests give it a fake transport.
"""

import base64
import json
import re
from typing import Any
from urllib.parse import unquote

import pytest
from fastapi.testclient import TestClient
from test_sessions import World
from test_sign_in import MEMBER_OID, SETTINGS, TENANT_KEY, FakeAccounts, hub_token, token

from familyhub_api.auth import TokenChecker
from familyhub_api.ideas import (
    AzureDevOpsBoard,
    BoardSettings,
    BoardUnavailable,
    Conflict,
    WorkItem,
)
from familyhub_api.main import create_app

PROJECT_FIELDS = {"System.State": "New", "System.BoardColumn": "Idea"}
SETTINGS_FOR_BOARD = BoardSettings("https://dev.azure.com/example", "FamilyHub", "pat")
BOARD_API = "https://dev.azure.com/example/FamilyHub/_apis/wit"


def split_tags(tags: str) -> list[str]:
    return [tag.strip() for tag in tags.split(";") if tag.strip()]


class FakeAzureDevOps:
    """Azure DevOps' work item REST API in memory, as a transport for the real AzureDevOpsBoard: work items
    with fields, and a revision that goes up with each change.

    System.Tags behaves as it does in Azure DevOps: an "add" in a work item's JSON Patch only adds tags and
    keeps the ones already there, and a "replace" sets them to exactly what's sent (Work Items - Update,
    "Add a tag" and "Update a tag", api-version 7.1). So a fix that only works on a fake that replaces tags
    fails here, as it did on the real board (AB#127).
    """

    def __init__(self) -> None:
        self.items: dict[int, WorkItem] = {}
        self.next_id = 500
        self.updates = 0
        self.fail = False
        # Revisions to claim someone else got to first, once each.
        self.clash_on: set[int] = set()
        # What create was given, as sent.
        self.created: list[tuple[str, dict[str, str]]] = []

    def add(self, work_item_type: str = "User Story", tags: str = "", **fields: Any) -> int:
        self.next_id += 1
        self.items[self.next_id] = WorkItem(
            id=self.next_id,
            rev=1,
            fields={
                "System.WorkItemType": work_item_type,
                "System.Tags": tags,
                "Microsoft.VSTS.Common.StateChangeDate": "2026-11-27T10:00:00Z",
                **PROJECT_FIELDS,
                **fields,
            },
        )
        return self.next_id

    def __call__(
        self, method: str, url: str, headers: dict[str, str], body: bytes | None
    ) -> tuple[int, bytes]:
        if self.fail:
            return 503, b"down"
        path = url.removeprefix(BOARD_API).split("?")[0]
        sent = json.loads(body) if body else None
        if method == "POST" and path.startswith("/workitems/$"):
            return self._create(unquote(path.removeprefix("/workitems/$")), sent)
        if method == "GET" and path.startswith("/workitems/"):
            item = self.items.get(int(path.removeprefix("/workitems/")))
            return (404, b"{}") if item is None else self._answer(item)
        if method == "PATCH" and path.startswith("/workitems/"):
            return self._update(int(path.removeprefix("/workitems/")), sent)
        if method == "POST" and path == "/wiql":
            [tag] = re.findall(r"CONTAINS '([^']*)'", sent["query"])
            found = [{"id": item.id} for item in self.items.values() if tag in tags_of(item)]
            return 200, json.dumps({"workItems": found}).encode()
        if method == "POST" and path == "/workitemsbatch":
            value = [self._json(self.items[n]) for n in sent["ids"] if n in self.items]
            return 200, json.dumps({"value": value}).encode()
        return 400, b"{}"

    def _create(self, work_item_type: str, patch: list[dict[str, Any]]) -> tuple[int, bytes]:
        fields = {op["path"].removeprefix("/fields/"): op["value"] for op in patch if op["op"] == "add"}
        self.created.append((work_item_type, fields))
        return self._answer(self.items[self.add(work_item_type, **fields)])

    def _update(self, work_item_id: int, patch: list[dict[str, Any]]) -> tuple[int, bytes]:
        item = self.items.get(work_item_id)
        if item is None:
            return 404, b"{}"
        for op in patch:
            if op["op"] == "test" and op["path"] == "/rev":
                if op["value"] in self.clash_on:
                    self.clash_on.discard(op["value"])
                    tags = item.fields["System.Tags"] + "; added elsewhere"
                    clashed = item.fields | {"System.Tags": tags}
                    self.items[work_item_id] = WorkItem(item.id, item.rev + 1, clashed)
                    return 412, b"{}"
                if op["value"] != item.rev:
                    return 412, b"{}"
        fields = dict(item.fields)
        for op in patch:
            name = op["path"].removeprefix("/fields/")
            if op["op"] == "test":
                continue
            if op["op"] == "add" and name == "System.Tags":
                # Only adds: the tags already on the card stay, as on the real board.
                have = split_tags(fields.get(name, ""))
                known = {tag.lower() for tag in have}
                new = [tag for tag in split_tags(op["value"]) if tag.lower() not in known]
                fields[name] = "; ".join(have + new)
            elif op["op"] in ("add", "replace"):
                fields[name] = op["value"]
            elif op["op"] == "remove":
                fields.pop(name, None)
        self.updates += 1
        self.items[work_item_id] = WorkItem(item.id, item.rev + 1, fields)
        return self._answer(self.items[work_item_id])

    @staticmethod
    def _json(item: WorkItem) -> dict[str, Any]:
        return {"id": item.id, "rev": item.rev, "fields": item.fields}

    def _answer(self, item: WorkItem) -> tuple[int, bytes]:
        return 200, json.dumps(self._json(item)).encode()


def tags_of(item: WorkItem) -> list[str]:
    return split_tags(item.fields.get("System.Tags", ""))


@pytest.fixture
def board() -> FakeAzureDevOps:
    return FakeAzureDevOps()


@pytest.fixture
def client(board: FakeAzureDevOps) -> TestClient:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    accounts = FakeAccounts({MEMBER_OID: "ross"})
    adapter = AzureDevOpsBoard(SETTINGS_FOR_BOARD, board)
    return TestClient(create_app(checker=checker, accounts=accounts, board=adapter))


def hub() -> dict[str, str]:
    return {"Authorization": f"Bearer {hub_token()}"}


def send(client: TestClient, **idea: Any) -> Any:
    return client.post(
        "/ideas", json={"kind": "idea", "text": "A dog", "sender": "Sam"} | idea, headers=hub()
    )


def vote(client: TestClient, work_item_id: int, count: int) -> Any:
    return client.put(f"/ideas/{work_item_id}/votes", json={"count": count}, headers=hub())


# POST /ideas


def test_an_idea_becomes_a_user_story_in_idea_tagged_from_kids(
    client: TestClient, board: FakeAzureDevOps
) -> None:
    response = send(client, text="  A trampoline   timer ", sender="Sam")

    assert response.status_code == 201, response.text
    work_item_id = response.json()["id"]
    item = board.items[work_item_id]
    assert item.fields["System.WorkItemType"] == "User Story"
    assert item.fields["System.Title"] == "A trampoline timer"
    assert item.fields["System.Tags"] == "from-kids"
    assert "A trampoline timer" in item.fields["System.Description"]
    assert "Sam" in item.fields["System.Description"]
    # Created in New, the state and the column: nothing sets a state or a column.
    [(_, sent)] = board.created
    assert not {"System.State", "System.BoardColumn"} & sent.keys()


def test_a_bug_becomes_a_bug_with_the_part_of_the_hub_in_its_repro_steps(
    client: TestClient, board: FakeAzureDevOps
) -> None:
    response = send(client, kind="bug", text="The clock is wrong", sender="Alex", part="Today")

    assert response.status_code == 201, response.text
    item = board.items[response.json()["id"]]
    assert item.fields["System.WorkItemType"] == "Bug"
    assert item.fields["System.Tags"] == "from-kids"
    # A Bug shows Repro Steps where a story shows its Description, so it gets both, as board.mjs does.
    for field in ("System.Description", "Microsoft.VSTS.TCM.ReproSteps"):
        assert "The clock is wrong" in item.fields[field]
        assert "Alex" in item.fields[field]
        assert "Today" in item.fields[field]


def test_the_text_is_escaped_so_it_cant_put_html_on_the_card(
    client: TestClient, board: FakeAzureDevOps
) -> None:
    response = send(client, text="<img src=x onerror=alert(1)>", sender="<b>Sam</b>")

    description = board.items[response.json()["id"]].fields["System.Description"]
    assert "<img" not in description
    assert "&lt;img src=x onerror=alert(1)&gt;" in description
    assert "&lt;b&gt;Sam&lt;/b&gt;" in description


def test_200_characters_is_fine(client: TestClient) -> None:
    assert send(client, text="a" * 200).status_code == 201


@pytest.mark.parametrize(
    "idea",
    [
        {"text": "a" * 201},
        {"text": "   "},
        {"kind": "wish"},
        {"sender": ""},
        {"sender": "a" * 51},
        # A bug says which part of the Hub.
        {"kind": "bug"},
        {"kind": "bug", "part": "a" * 51},
    ],
)
def test_bad_ideas_are_a_422_and_create_nothing(
    client: TestClient, board: FakeAzureDevOps, idea: dict
) -> None:
    assert send(client, **idea).status_code == 422
    assert board.items == {}


# PUT /ideas/{id}/votes


def test_votes_leave_one_me_too_tag_and_keep_the_others(client: TestClient, board: FakeAzureDevOps) -> None:
    work_item_id = board.add(tags="from-kids; me too: 2; Today")

    response = vote(client, work_item_id, 3)

    assert response.status_code == 204, response.text
    assert sorted(tags_of(board.items[work_item_id])) == ["Today", "from-kids", "me too: 3"]


def test_votes_2_then_3_then_0_leave_one_me_too_tag_then_none(
    client: TestClient, board: FakeAzureDevOps
) -> None:
    # AB#127: the real board kept every old "me too" tag, as an "add" on System.Tags only adds.
    work_item_id = board.add(tags="from-kids; Today")

    seen = []
    for count in (2, 3, 0):
        assert vote(client, work_item_id, count).status_code == 204
        seen.append(sorted(tags_of(board.items[work_item_id])))

    assert seen == [
        ["Today", "from-kids", "me too: 2"],
        ["Today", "from-kids", "me too: 3"],
        ["Today", "from-kids"],
    ]


def test_the_first_vote_adds_the_tag(client: TestClient, board: FakeAzureDevOps) -> None:
    work_item_id = board.add(tags="from-kids")
    vote(client, work_item_id, 1)
    assert tags_of(board.items[work_item_id]) == ["from-kids", "me too: 1"]


def test_more_than_one_me_too_tag_is_tidied_to_one(client: TestClient, board: FakeAzureDevOps) -> None:
    work_item_id = board.add(tags="from-kids; me too: 1; Me Too: 4")
    vote(client, work_item_id, 5)
    assert tags_of(board.items[work_item_id]) == ["from-kids", "me too: 5"]


def test_no_votes_means_no_me_too_tag(client: TestClient, board: FakeAzureDevOps) -> None:
    work_item_id = board.add(tags="from-kids; me too: 1")
    vote(client, work_item_id, 0)
    assert tags_of(board.items[work_item_id]) == ["from-kids"]


def test_the_same_count_again_changes_nothing(client: TestClient, board: FakeAzureDevOps) -> None:
    work_item_id = board.add(tags="from-kids; me too: 2")
    assert vote(client, work_item_id, 2).status_code == 204
    assert board.updates == 0


def test_votes_are_written_again_if_the_card_changed_meanwhile(
    client: TestClient, board: FakeAzureDevOps
) -> None:
    work_item_id = board.add(tags="from-kids")
    board.clash_on.add(1)

    assert vote(client, work_item_id, 2).status_code == 204
    assert sorted(tags_of(board.items[work_item_id])) == ["added elsewhere", "from-kids", "me too: 2"]


def test_votes_on_a_card_not_from_the_hub_are_refused_and_change_nothing(
    client: TestClient, board: FakeAzureDevOps
) -> None:
    work_item_id = board.add(tags="me too: 1; from-kids-ish")

    assert vote(client, work_item_id, 3).status_code == 403
    assert board.updates == 0
    assert board.items[work_item_id].fields["System.Tags"] == "me too: 1; from-kids-ish"


def test_votes_on_a_card_that_doesnt_exist_are_a_404(client: TestClient) -> None:
    assert vote(client, 9999, 1).status_code == 404


@pytest.mark.parametrize("count", [-1, 10000])
def test_a_count_out_of_range_is_a_422(client: TestClient, board: FakeAzureDevOps, count: int) -> None:
    work_item_id = board.add(tags="from-kids")
    assert vote(client, work_item_id, count).status_code == 422
    assert board.updates == 0


# GET /ideas


def test_ideas_lists_only_from_kids_cards_with_their_column_and_state_change(
    client: TestClient, board: FakeAzureDevOps
) -> None:
    idea = board.add(tags="from-kids; me too: 2")
    board.add(tags="Today")
    refined = board.add(
        tags="from-kids",
        **{
            "System.BoardColumn": "Refined",
            "Microsoft.VSTS.Common.StateChangeDate": "2026-11-28T09:30:00Z",
        },
    )
    review = board.add(
        "Bug", tags="from-kids", **{"System.State": "Resolved", "System.BoardColumn": "In review"}
    )
    removed = board.add(tags="from-kids", **{"System.State": "Removed", "System.BoardColumn": "Idea"})

    response = client.get("/ideas", headers=hub())

    assert response.status_code == 200, response.text
    assert response.json() == {
        "ideas": [
            {"id": idea, "column": "Idea", "state_changed_at": "2026-11-27T10:00:00Z"},
            {"id": refined, "column": "Refined", "state_changed_at": "2026-11-28T09:30:00Z"},
            {"id": review, "column": "In review", "state_changed_at": "2026-11-27T10:00:00Z"},
            {"id": removed, "column": "Removed", "state_changed_at": "2026-11-27T10:00:00Z"},
        ]
    }


@pytest.mark.parametrize(
    ("on_the_board", "for_the_hub"),
    [
        ("New", "Idea"),
        ("Refined", "Refined"),
        ("Develop", "Active"),
        ("Develop Done", "In review"),
        ("Test", "In review"),
        ("Test Pass", "In review"),
        ("Done", "Done"),
        # The names before #182, until the board's columns are changed.
        ("Idea", "Idea"),
        ("Active", "Active"),
        ("In review", "In review"),
    ],
)
def test_the_hub_gets_each_column_by_the_name_it_knows(
    client: TestClient, board: FakeAzureDevOps, on_the_board: str, for_the_hub: str
) -> None:
    board.add(tags="from-kids", **{"System.BoardColumn": on_the_board})
    [idea] = client.get("/ideas", headers=hub()).json()["ideas"]
    assert idea["column"] == for_the_hub


def test_a_card_off_the_board_gets_its_column_from_its_state(
    client: TestClient, board: FakeAzureDevOps
) -> None:
    done = board.add(tags="from-kids", **{"System.State": "Closed", "System.BoardColumn": ""})
    [idea] = client.get("/ideas", headers=hub()).json()["ideas"]
    assert idea == {"id": done, "column": "Done", "state_changed_at": "2026-11-27T10:00:00Z"}


# Who may call


def endpoints(client: TestClient, bearer: str | None) -> list[int]:
    headers = {"Authorization": f"Bearer {bearer}"} if bearer else {}
    return [
        client.post(
            "/ideas", json={"kind": "idea", "text": "A dog", "sender": "Sam"}, headers=headers
        ).status_code,
        client.put("/ideas/501/votes", json={"count": 1}, headers=headers).status_code,
        client.get("/ideas", headers=headers).status_code,
    ]


def test_a_member_is_refused_all_three(client: TestClient, board: FakeAzureDevOps) -> None:
    board.add(tags="from-kids")
    assert endpoints(client, token()) == [403, 403, 403]
    assert len(board.items) == 1 and board.updates == 0


def test_a_members_session_is_refused_all_three() -> None:
    world = World()
    session = world.session()
    assert endpoints(world.client, session) == [403, 403, 403]


def test_no_token_is_a_401_on_all_three(client: TestClient) -> None:
    assert endpoints(client, None) == [401, 401, 401]


def test_the_hub_is_let_in(client: TestClient, board: FakeAzureDevOps) -> None:
    board.add(tags="from-kids")
    assert endpoints(client, hub_token()) == [201, 204, 200]


# When the board can't be reached


def test_without_the_board_set_up_it_says_so() -> None:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    client = TestClient(create_app(checker=checker, accounts=FakeAccounts({})))
    response = client.get("/ideas", headers=hub())
    assert response.status_code == 503
    assert "set up" in response.json()["detail"]


def test_a_board_that_cant_be_reached_is_a_503(client: TestClient, board: FakeAzureDevOps) -> None:
    board.fail = True
    assert endpoints(client, hub_token()) == [503, 503, 503]


# The settings


def test_settings_come_from_the_app_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DEVOPS_ORGANIZATION_URL", "https://dev.azure.com/example/")
    monkeypatch.setenv("DEVOPS_PROJECT", "FamilyHub")
    monkeypatch.setenv("DEVOPS_TOKEN", "secret")
    assert BoardSettings.from_environment() == BoardSettings(
        "https://dev.azure.com/example", "FamilyHub", "secret"
    )


@pytest.mark.parametrize(
    "value", ["", "  ", "@Microsoft.KeyVault(VaultName=kv;SecretName=devops-ideas-token)"]
)
def test_no_token_or_an_unresolved_reference_means_not_set_up(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    monkeypatch.setenv("DEVOPS_ORGANIZATION_URL", "https://dev.azure.com/example")
    monkeypatch.setenv("DEVOPS_PROJECT", "FamilyHub")
    monkeypatch.setenv("DEVOPS_TOKEN", value)
    assert BoardSettings.from_environment() is None


# The Azure DevOps adapter, with a fake transport: what it would send, and what it makes of the answers.


class FakeTransport:
    def __init__(self, *answers: tuple[int, Any]) -> None:
        self.answers = list(answers)
        self.requests: list[dict[str, Any]] = []

    def __call__(
        self, method: str, url: str, headers: dict[str, str], body: bytes | None
    ) -> tuple[int, bytes]:
        self.requests.append(
            {"method": method, "url": url, "headers": headers, "body": json.loads(body) if body else None}
        )
        status, answer = self.answers.pop(0)
        return status, answer if isinstance(answer, bytes) else json.dumps(answer).encode()


def test_creating_posts_a_json_patch_with_the_token_as_basic_auth() -> None:
    transport = FakeTransport((200, {"id": 42, "rev": 1, "fields": {}}))
    board = AzureDevOpsBoard(SETTINGS_FOR_BOARD, transport)

    assert board.create("User Story", {"System.Title": "A dog", "System.Tags": "from-kids"}) == 42

    [request] = transport.requests
    assert request["method"] == "POST"
    assert request["url"] == (
        "https://dev.azure.com/example/FamilyHub/_apis/wit/workitems/$User%20Story?api-version=7.1"
    )
    assert request["headers"]["Content-Type"] == "application/json-patch+json"
    assert request["headers"]["Authorization"] == "Basic " + base64.b64encode(b":pat").decode()
    assert request["body"] == [
        {"op": "add", "path": "/fields/System.Title", "value": "A dog"},
        {"op": "add", "path": "/fields/System.Tags", "value": "from-kids"},
    ]


def test_setting_tags_replaces_them_and_tests_the_revision_so_a_change_meanwhile_is_a_conflict() -> None:
    transport = FakeTransport((200, {"id": 42, "rev": 4, "fields": {}}), (412, {"message": "rev"}))
    board = AzureDevOpsBoard(SETTINGS_FOR_BOARD, transport)

    board.set_tags(42, 3, ["from-kids", "me too: 1"])
    with pytest.raises(Conflict):
        board.set_tags(42, 3, ["from-kids", "me too: 1"])

    request = transport.requests[0]
    assert request["method"] == "PATCH"
    assert request["url"] == "https://dev.azure.com/example/FamilyHub/_apis/wit/workitems/42?api-version=7.1"
    assert request["body"] == [
        {"op": "test", "path": "/rev", "value": 3},
        # A "replace", as an "add" only adds tags and the old "me too" would stay (AB#127).
        {"op": "replace", "path": "/fields/System.Tags", "value": "from-kids; me too: 1"},
    ]


def test_getting_a_card_that_isnt_there_is_none() -> None:
    board = AzureDevOpsBoard(SETTINGS_FOR_BOARD, FakeTransport((404, {"message": "no"})))
    assert board.get(9999) is None


def test_getting_a_card_gives_its_revision_and_fields() -> None:
    answer = {"id": 7, "rev": 3, "fields": {"System.Tags": "from-kids"}}
    transport = FakeTransport((200, answer))
    assert AzureDevOpsBoard(SETTINGS_FOR_BOARD, transport).get(7) == WorkItem(
        7, 3, {"System.Tags": "from-kids"}
    )
    assert transport.requests[0]["url"].startswith(
        "https://dev.azure.com/example/FamilyHub/_apis/wit/workitems/7?"
    )


def test_tagged_queries_then_reads_the_cards_in_batches_of_200() -> None:
    ids = [{"id": n} for n in range(1, 202)]
    transport = FakeTransport(
        (200, {"workItems": ids}),
        (
            200,
            {"value": [{"id": n, "rev": 1, "fields": {"System.Tags": "from-kids"}} for n in range(1, 201)]},
        ),
        (200, {"value": [{"id": 201, "rev": 1, "fields": {"System.Tags": "from-kids"}}]}),
    )
    found = AzureDevOpsBoard(SETTINGS_FOR_BOARD, transport).tagged("from-kids")

    assert [item.id for item in found] == list(range(1, 202))
    wiql, first, second = transport.requests
    assert wiql["url"] == "https://dev.azure.com/example/FamilyHub/_apis/wit/wiql?api-version=7.1"
    assert "[System.Tags] CONTAINS 'from-kids'" in wiql["body"]["query"]
    assert "@project" in wiql["body"]["query"]
    assert first["url"] == "https://dev.azure.com/example/FamilyHub/_apis/wit/workitemsbatch?api-version=7.1"
    assert first["body"]["ids"] == list(range(1, 201))
    assert "System.BoardColumn" in first["body"]["fields"]
    assert second["body"]["ids"] == [201]


def test_tagged_with_nothing_found_asks_no_more() -> None:
    transport = FakeTransport((200, {"workItems": []}))
    assert AzureDevOpsBoard(SETTINGS_FOR_BOARD, transport).tagged("from-kids") == []
    assert len(transport.requests) == 1


@pytest.mark.parametrize(
    "answer",
    [
        (401, b""),
        # A refused token can come back as a 203 with a sign-in page rather than a 401.
        (203, b"<html>Sign in</html>"),
        (500, {"message": "oops"}),
    ],
)
def test_a_refusal_or_failure_is_board_unavailable(answer: tuple[int, Any]) -> None:
    board = AzureDevOpsBoard(SETTINGS_FOR_BOARD, FakeTransport(answer))
    with pytest.raises(BoardUnavailable):
        board.get(1)
