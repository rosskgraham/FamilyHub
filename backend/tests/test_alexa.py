"""POST /alexa: the private "Family Hub" skill (#161, ADR 0020). Requests are signed by a test CA standing in
for Amazon's, so nothing calls Amazon, and the Shopping list is the stand-in for Cosmos DB."""

import base64
import json
import logging
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from azure.cosmos.exceptions import CosmosHttpResponseError
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.serialization import Encoding
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
from fastapi.testclient import TestClient
from test_lists import START, Clock, FakeStore, add, send
from test_live import FakeLive
from test_sign_in import MEMBER_OID, SETTINGS, TENANT_KEY, FakeAccounts

from familyhub_api.alexa import GOODBYES, Verifier, removal, trusted_roots, valid_cert_url
from familyhub_api.auth import TokenChecker
from familyhub_api.lists import match_name
from familyhub_api.main import create_app

SKILL_ID = "amzn1.ask.skill.00000000-0000-0000-0000-000000000001"
CERT_URL = "https://s3.amazonaws.com/echo.api/echo-api-cert-12.pem"
USER_ID = "amzn1.ask.account.SECRETUSERID"


def _name(common_name: str) -> x509.Name:
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, common_name)])


def _key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _cert(
    subject: str,
    key: rsa.RSAPrivateKey,
    issuer: str,
    issuer_key: rsa.RSAPrivateKey,
    *,
    ca: bool,
    names: list[str] | None = None,
    not_before: datetime = START - timedelta(days=1),
    not_after: datetime = START + timedelta(days=30),
) -> x509.Certificate:
    builder = (
        x509.CertificateBuilder()
        .subject_name(_name(subject))
        .issuer_name(_name(issuer))
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(not_before)
        .not_valid_after(not_after)
        .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True)
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
        .add_extension(
            x509.AuthorityKeyIdentifier.from_issuer_public_key(issuer_key.public_key()), critical=False
        )
    )
    if ca:
        builder = builder.add_extension(
            x509.KeyUsage(
                digital_signature=False,
                content_commitment=False,
                key_encipherment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=True,
                crl_sign=True,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
    else:
        builder = (
            builder.add_extension(
                x509.KeyUsage(
                    digital_signature=True,
                    content_commitment=False,
                    key_encipherment=True,
                    data_encipherment=False,
                    key_agreement=False,
                    key_cert_sign=False,
                    crl_sign=False,
                    encipher_only=False,
                    decipher_only=False,
                ),
                critical=True,
            )
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .add_extension(
                x509.SubjectAlternativeName([x509.DNSName(name) for name in names or []]), critical=False
            )
        )
    return builder.sign(issuer_key, hashes.SHA256())


ROOT_KEY = _key()
ROOT = _cert("Test Root", ROOT_KEY, "Test Root", ROOT_KEY, ca=True)
INTERMEDIATE_KEY = _key()
INTERMEDIATE = _cert("Test Intermediate", INTERMEDIATE_KEY, "Test Root", ROOT_KEY, ca=True)
LEAF_KEY = _key()


def leaf(**kwargs: Any) -> x509.Certificate:
    kwargs.setdefault("names", ["echo-api.amazon.com"])
    return _cert("echo-api.amazon.com", LEAF_KEY, "Test Intermediate", INTERMEDIATE_KEY, ca=False, **kwargs)


def pem(*certs: x509.Certificate) -> bytes:
    return b"".join(cert.public_bytes(Encoding.PEM) for cert in certs)


class FakeAmazon:
    """Serves certificate chains by URL, and counts the fetches."""

    def __init__(self) -> None:
        self.chains: dict[str, bytes] = {}
        self.fetched: list[str] = []

    def __call__(self, url: str) -> bytes:
        self.fetched.append(url)
        return self.chains[url]


def body(
    request: dict[str, Any], timestamp: datetime = START, application_id: str = SKILL_ID, new: bool = True
) -> bytes:
    envelope = {
        "version": "1.0",
        "session": {
            "new": new,
            "sessionId": "amzn1.echo-api.session.1",
            "application": {"applicationId": application_id},
            "user": {"userId": USER_ID},
        },
        "context": {
            "System": {
                "application": {"applicationId": application_id},
                "user": {"userId": USER_ID},
                "device": {"deviceId": "amzn1.ask.device.1"},
            }
        },
        "request": {
            "requestId": "amzn1.echo-api.request.1",
            "timestamp": timestamp.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "locale": "en-GB",
        }
        | request,
    }
    return json.dumps(envelope).encode()


def add_item(item: str | None, request_id: str = "amzn1.echo-api.request.1") -> dict[str, Any]:
    slot: dict[str, Any] = {"name": "item", "confirmationStatus": "NONE"}
    if item is not None:
        slot["value"] = item
    return {
        "type": "IntentRequest",
        "requestId": request_id,
        "intent": {"name": "AddItemIntent", "confirmationStatus": "NONE", "slots": {"item": slot}},
    }


def intent(name: str, request_id: str = "amzn1.echo-api.request.1") -> dict[str, Any]:
    return {
        "type": "IntentRequest",
        "requestId": request_id,
        "intent": {"name": name, "confirmationStatus": "NONE"},
    }


def sign(raw: bytes, key: rsa.RSAPrivateKey = LEAF_KEY) -> str:
    return base64.b64encode(key.sign(raw, padding.PKCS1v15(), hashes.SHA256())).decode()


@pytest.fixture
def store() -> FakeStore:
    return FakeStore()


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def live() -> FakeLive:
    return FakeLive()


@pytest.fixture
def amazon() -> FakeAmazon:
    fake = FakeAmazon()
    fake.chains[CERT_URL] = pem(leaf(), INTERMEDIATE)
    return fake


def make_client(
    store: FakeStore | None, clock: Clock, live: FakeLive, amazon: FakeAmazon, skill_id: str | None = SKILL_ID
) -> TestClient:
    checker = TokenChecker(SETTINGS, signing_key_for=lambda _token: TENANT_KEY.public_key())
    verifier = Verifier(roots=[ROOT], fetch=amazon, clock=clock)
    return TestClient(
        create_app(
            checker=checker,
            accounts=FakeAccounts({MEMBER_OID: "ross"}),
            store=store,
            live=live,
            clock=clock,
            alexa_skill_id=skill_id or "",
            alexa_verifier=verifier,
        )
    )


@pytest.fixture
def client(store: FakeStore, clock: Clock, live: FakeLive, amazon: FakeAmazon) -> TestClient:
    return make_client(store, clock, live, amazon)


def post(
    client: TestClient,
    raw: bytes,
    signature: str | None = "sign",
    cert_url: str | None = CERT_URL,
) -> Any:
    headers = {"Content-Type": "application/json"}
    if signature == "sign":
        signature = sign(raw)
    if signature is not None:
        headers["Signature-256"] = signature
    if cert_url is not None:
        headers["SignatureCertChainUrl"] = cert_url
    return client.post("/alexa", content=raw, headers=headers)


def speech(response: Any) -> str:
    return response.json()["response"]["outputSpeech"]["text"]


def to_get(store: FakeStore) -> list[str]:
    return [
        doc["text"]
        for doc in store.shopping.docs.values()
        if doc["kind"] == "item" and not doc["tickedOff"] and not doc["removed"]
    ]


# Adding


def listening(response: Any) -> bool:
    """Whether Alexa keeps listening for another item: the session open, and the item slot asked for."""
    answer = response.json()["response"]
    if answer.get("shouldEndSession") is not False or "reprompt" not in answer:
        return False
    [directive] = answer["directives"]
    return (
        directive["type"] == "Dialog.ElicitSlot"
        and directive["slotToElicit"] == "item"
        and directive["updatedIntent"]["name"] == "AddItemIntent"
    )


def ended(response: Any) -> bool:
    return response.json()["response"]["shouldEndSession"] is True


def test_a_signed_add_puts_the_item_on_the_shopping_list_and_keeps_listening(
    client: TestClient, store: FakeStore, live: FakeLive
) -> None:
    response = post(client, body(add_item("milk")))

    assert response.status_code == 200, response.text
    assert speech(response) == "Added Milk. Anything else?"
    assert listening(response)
    assert response.json()["version"] == "1.0"
    assert to_get(store) == ["Milk"]
    [logged] = store.shopping.log()
    assert (logged["type"], logged["sentBy"], logged["text"]) == ("add", "alexa", "Milk")
    assert live.messages == [("alexa", "started"), ("shopping", 1)]


def test_several_items_in_one_conversation(client: TestClient, store: FakeStore, live: FakeLive) -> None:
    launch = post(client, body({"type": "LaunchRequest", "requestId": "r1"}, new=True))
    eggs = post(client, body(add_item("eggs", "r2"), new=False))
    bread = post(client, body(add_item("bread", "r3"), new=False))
    done = post(client, body(intent("DoneIntent", "r4"), new=False))

    assert speech(launch) == "What should I add to, or remove from, the Shopping list?"
    assert listening(launch)
    assert speech(eggs) == "Added Eggs. Anything else?"
    assert listening(eggs)
    assert speech(bread) == "Added Bread. Anything else?"
    assert listening(bread)
    assert ended(done)
    assert speech(done) == "Okay, bye."
    assert sorted(to_get(store)) == ["Bread", "Eggs"]
    assert [(d["type"], d["text"], d["sentBy"]) for d in store.shopping.log()] == [
        ("add", "Eggs", "alexa"),
        ("add", "Bread", "alexa"),
    ]
    assert live.messages == [("alexa", "started"), ("shopping", 1), ("shopping", 2), ("alexa", "ended")]


@pytest.mark.parametrize(
    "name", ["DoneIntent", "AMAZON.NoIntent", "AMAZON.StopIntent", "AMAZON.CancelIntent"]
)
def test_thats_all_no_stop_and_cancel_say_goodbye_and_end(
    client: TestClient, store: FakeStore, live: FakeLive, name: str
) -> None:
    response = post(client, body(intent(name), new=False))

    assert response.status_code == 200
    assert ended(response)
    assert speech(response) == "Okay, bye."
    assert store.shopping.docs == {}
    assert live.messages == [("alexa", "ended")]


@pytest.mark.parametrize("heard", ["that's all", "No", "nothing else", "stop"])
def test_a_goodbye_heard_as_an_item_ends_without_adding(
    client: TestClient, store: FakeStore, live: FakeLive, heard: str
) -> None:
    response = post(client, body(add_item(heard), new=False))

    assert ended(response)
    assert speech(response) == "Okay, bye."
    assert store.shopping.docs == {}


def test_the_session_ending_on_its_own_says_so_on_the_live_channel(
    client: TestClient, live: FakeLive
) -> None:
    response = post(
        client, body({"type": "SessionEndedRequest", "reason": "EXCEEDED_MAX_REPROMPTS"}, new=False)
    )

    assert response.status_code == 200
    assert response.json() == {"version": "1.0", "response": {}}
    assert live.messages == [("alexa", "ended")]


def test_live_announcements_failing_dont_stop_the_add(
    client: TestClient, store: FakeStore, live: FakeLive
) -> None:
    live.fail = True

    response = post(client, body(add_item("milk")))

    assert speech(response) == "Added Milk. Anything else?"
    assert to_get(store) == ["Milk"]


def test_the_item_is_stored_as_heard_trimmed_and_capitalised(client: TestClient, store: FakeStore) -> None:
    post(client, body(add_item("  oat milk  ")))

    assert to_get(store) == ["Oat milk"]


def test_a_long_item_is_cut_to_200_characters(client: TestClient, store: FakeStore) -> None:
    response = post(client, body(add_item("a" * 300)))

    assert response.status_code == 200
    assert to_get(store) == ["A" + "a" * 199]


def test_the_same_request_twice_adds_one_item(client: TestClient, store: FakeStore) -> None:
    raw = body(add_item("milk"))

    first = post(client, raw)
    second = post(client, raw)

    assert speech(first) == speech(second) == "Added Milk. Anything else?"
    assert to_get(store) == ["Milk"]
    assert len(store.shopping.log()) == 1


def test_an_item_already_to_get_isnt_added_again(client: TestClient, store: FakeStore) -> None:
    send(client, add("Milk"))

    response = post(client, body(add_item("milk.")))

    assert response.status_code == 200
    assert speech(response) == "Milk's already on the list. Anything else?"
    assert listening(response)
    assert to_get(store) == ["Milk"]


def test_an_item_only_ticked_off_is_added(client: TestClient, store: FakeStore) -> None:
    milk = add("Milk")
    send(client, milk)
    send(client, {"id": "00000000-0000-0000-0000-0000000000aa", "type": "tick", "item_id": milk["item_id"]})

    response = post(client, body(add_item("milk")))

    assert speech(response) == "Added Milk. Anything else?"
    assert to_get(store) == ["Milk"]
    assert len([d for d in store.shopping.docs.values() if d["kind"] == "item"]) == 2


def test_an_add_with_no_item_asks_for_one(client: TestClient, store: FakeStore) -> None:
    for item in (None, "   "):
        response = post(client, body(add_item(item)))

        assert response.status_code == 200
        assert "What should I add" in speech(response)
        assert listening(response)
    assert store.shopping.docs == {}


def test_when_cosmos_fails_alexa_says_so_and_logs_nothing_personal(
    client: TestClient, store: FakeStore, live: FakeLive, caplog: pytest.LogCaptureFixture
) -> None:
    def failing(_writes: object) -> None:
        raise CosmosHttpResponseError(status_code=503, message="Service unavailable")

    store.shopping.commit = failing  # type: ignore[method-assign]

    with caplog.at_level(logging.DEBUG):
        response = post(client, body(add_item("secret biscuits")))

    assert response.status_code == 200
    assert speech(response) == "Sorry, I couldn't reach the Shopping list. Try again in a minute."
    assert ended(response)
    assert live.messages == [("alexa", "started"), ("alexa", "ended")]
    assert caplog.records, "the failure is logged"
    assert "biscuits" not in caplog.text.lower()
    assert USER_ID not in caplog.text


# Removing


def remove_item(item: str | None, request_id: str = "amzn1.echo-api.request.1") -> dict[str, Any]:
    request = add_item(item, request_id)
    request["intent"]["name"] = "RemoveItemIntent"
    return request


def ticked_off(store: FakeStore) -> list[str]:
    return [
        doc["text"]
        for doc in store.shopping.docs.values()
        if doc["kind"] == "item" and doc["tickedOff"] and not doc["removed"]
    ]


def tick(client: TestClient, item: dict[str, Any]) -> None:
    send(client, {"id": str(uuid4()), "type": "tick", "item_id": item["item_id"]})


def snapshot(store: FakeStore) -> str:
    return json.dumps(store.shopping.docs, sort_keys=True, default=str)


def test_remove_item_intent_ticks_the_item_off_and_keeps_listening(
    client: TestClient, store: FakeStore, live: FakeLive
) -> None:
    send(client, add("Cheese"), add("Milk"))
    live.messages.clear()

    response = post(client, body(remove_item("cheese")))

    assert response.status_code == 200, response.text
    assert speech(response) == "Ticked off Cheese. Anything else?"
    assert listening(response)
    assert ticked_off(store) == ["Cheese"]
    assert to_get(store) == ["Milk"]
    ticks = [d for d in store.shopping.log() if d["type"] == "tick"]
    assert [d["sentBy"] for d in ticks] == ["alexa"]
    assert live.messages == [("alexa", "started"), ("shopping", 3)]


@pytest.mark.parametrize(
    "heard",
    [
        "remove cheese",
        "and take cheese off the list",
        "delete cheese from the shopping list",
        "cross off cheese",
        "also tick off cheese",
        "take off cheese",
        "take cheese off",
        "Remove cheese.",
    ],
)
def test_a_remove_phrase_heard_as_the_item_ticks_off_and_adds_nothing(
    client: TestClient, store: FakeStore, heard: str
) -> None:
    send(client, add("Cheese"))

    response = post(client, body(add_item(heard)))

    assert speech(response) == "Ticked off Cheese. Anything else?"
    assert listening(response)
    assert ticked_off(store) == ["Cheese"]
    assert to_get(store) == []
    assert [d["type"] for d in store.shopping.log()] == ["add", "tick"]


@pytest.mark.parametrize(
    "heard",
    ["Add coffee", "and add coffee", "put coffee on the list", "add coffee to the list.", "and coffee"],
)
def test_an_add_phrase_heard_as_the_item_adds_only_the_item(
    client: TestClient, store: FakeStore, heard: str
) -> None:
    response = post(client, body(add_item(heard)))

    assert speech(response) == "Added Coffee. Anything else?"
    assert to_get(store) == ["Coffee"]


@pytest.mark.parametrize("heard", ["add", "and add", "and"])
def test_add_alone_heard_as_the_item_asks_for_one(client: TestClient, store: FakeStore, heard: str) -> None:
    response = post(client, body(add_item(heard)))

    assert "What should I add" in speech(response)
    assert store.shopping.docs == {}


@pytest.mark.parametrize("heard", ["added sugar", "putty", "address labels"])
def test_an_item_merely_starting_like_add_is_added_whole(
    client: TestClient, store: FakeStore, heard: str
) -> None:
    post(client, body(add_item(heard)))

    assert to_get(store) == [heard[0].upper() + heard[1:]]


@pytest.mark.parametrize("heard", ["removal boxes", "take away pizza", "nail polish remover"])
def test_an_item_merely_containing_remove_words_is_added(
    client: TestClient, store: FakeStore, heard: str
) -> None:
    response = post(client, body(add_item(heard)))

    assert speech(response).startswith("Added ")
    assert len(to_get(store)) == 1


def test_removing_matches_by_name_and_ticks_every_match(client: TestClient, store: FakeStore) -> None:
    send(client, add("Cheese"), add("cheese"), add("Apples"))

    response = post(client, body(remove_item("CHEESE.")))

    assert speech(response) == "Ticked off Cheese. Anything else?"
    assert sorted(ticked_off(store)) == ["Cheese", "cheese"]
    assert to_get(store) == ["Apples"]


def test_removing_doesnt_merge_plurals(client: TestClient, store: FakeStore) -> None:
    send(client, add("Apples"))
    before = snapshot(store)

    response = post(client, body(remove_item("apple")))

    assert speech(response) == "Apple isn't on the list. Anything else?"
    assert listening(response)
    assert snapshot(store) == before


def test_removing_something_not_on_the_list_says_so_and_changes_nothing(
    client: TestClient, store: FakeStore, live: FakeLive
) -> None:
    send(client, add("Milk"))
    before = snapshot(store)
    live.messages.clear()

    response = post(client, body(add_item("remove cheese"), new=False))

    assert speech(response) == "Cheese isn't on the list. Anything else?"
    assert listening(response)
    assert snapshot(store) == before
    assert live.messages == []


def test_removing_something_already_ticked_off_says_so_and_changes_nothing(
    client: TestClient, store: FakeStore
) -> None:
    cheese = add("Cheese")
    send(client, cheese)
    tick(client, cheese)
    before = snapshot(store)

    response = post(client, body(remove_item("cheese")))

    assert speech(response) == "Cheese is already ticked off. Anything else?"
    assert listening(response)
    assert snapshot(store) == before


def test_something_ticked_off_over_10_minutes_ago_isnt_on_the_list(
    client: TestClient, store: FakeStore, clock: Clock
) -> None:
    cheese = add("Cheese")
    send(client, cheese)
    tick(client, cheese)
    clock.now += timedelta(minutes=11)

    response = post(client, body(remove_item("cheese"), timestamp=clock.now))

    assert speech(response) == "Cheese isn't on the list. Anything else?"


@pytest.mark.parametrize(
    "request_",
    [
        remove_item(None),
        remove_item("   "),
        add_item("remove"),
        add_item("and delete"),
        add_item("take off"),
        add_item("remove from the list"),
    ],
)
def test_remove_with_no_item_gives_a_hint_and_adds_nothing(
    client: TestClient, store: FakeStore, request_: dict[str, Any]
) -> None:
    response = post(client, body(request_))

    assert speech(response) == "Say remove and the item, like remove milk. Anything else?"
    assert listening(response)
    assert store.shopping.docs == {}


def test_the_same_removal_twice_ticks_once(client: TestClient, store: FakeStore) -> None:
    send(client, add("Cheese"))
    raw = body(remove_item("cheese"))

    post(client, raw)
    post(client, raw)

    assert ticked_off(store) == ["Cheese"]
    assert [d["type"] for d in store.shopping.log()] == ["add", "tick"]


def test_a_retried_removal_finishes_what_the_first_started(client: TestClient, store: FakeStore) -> None:
    send(client, add("Cheese"), add("Cheese"))
    raw = body(remove_item("cheese"))
    commits = 0
    real_commit = store.shopping.commit

    def fail_the_second_tick(writes: Any) -> None:
        nonlocal commits
        commits += 1
        if commits == 2:
            raise CosmosHttpResponseError(status_code=503, message="Service unavailable")
        real_commit(writes)

    store.shopping.commit = fail_the_second_tick  # type: ignore[method-assign]
    failed = post(client, raw)
    store.shopping.commit = real_commit  # type: ignore[method-assign]
    post(client, raw)

    assert ended(failed)
    assert ticked_off(store) == ["Cheese", "Cheese"]
    assert [d["type"] for d in store.shopping.log()] == ["add", "add", "tick", "tick"]


def test_when_cosmos_fails_during_a_removal_alexa_says_so_and_logs_nothing_personal(
    client: TestClient, store: FakeStore, live: FakeLive, caplog: pytest.LogCaptureFixture
) -> None:
    send(client, add("Secret biscuits"))
    live.messages.clear()

    def failing(_writes: object) -> None:
        raise CosmosHttpResponseError(status_code=503, message="Service unavailable")

    store.shopping.commit = failing  # type: ignore[method-assign]

    with caplog.at_level(logging.DEBUG):
        response = post(client, body(remove_item("secret biscuits")))

    assert response.status_code == 200
    assert speech(response) == "Sorry, I couldn't reach the Shopping list. Try again in a minute."
    assert ended(response)
    assert live.messages == [("alexa", "started"), ("alexa", "ended")]
    assert caplog.records, "the failure is logged"
    assert "biscuits" not in caplog.text.lower()
    assert USER_ID not in caplog.text


def test_a_conversation_can_add_then_remove(client: TestClient, store: FakeStore, live: FakeLive) -> None:
    post(client, body({"type": "LaunchRequest", "requestId": "r1"}, new=True))
    milk = post(client, body(add_item("milk", "r2"), new=False))
    removed = post(client, body(add_item("remove milk", "r3"), new=False))
    done = post(client, body(intent("DoneIntent", "r4"), new=False))

    assert speech(milk) == "Added Milk. Anything else?"
    assert speech(removed) == "Ticked off Milk. Anything else?"
    assert listening(removed)
    assert ended(done)
    assert ticked_off(store) == ["Milk"]
    assert live.messages == [("alexa", "started"), ("shopping", 1), ("shopping", 2), ("alexa", "ended")]


# Other requests


def test_launch_asks_what_to_add_keeps_listening_and_says_its_started(
    client: TestClient, live: FakeLive
) -> None:
    response = post(client, body({"type": "LaunchRequest"}))

    assert response.status_code == 200
    assert speech(response) == "What should I add to, or remove from, the Shopping list?"
    assert listening(response)
    assert live.messages == [("alexa", "started")]


@pytest.mark.parametrize("name", ["AMAZON.HelpIntent", "AMAZON.FallbackIntent"])
def test_help_and_fallback_answer_briefly_and_keep_listening(
    client: TestClient, store: FakeStore, live: FakeLive, name: str
) -> None:
    response = post(client, body(intent(name), new=False))

    assert response.status_code == 200
    assert 0 < len(speech(response)) <= 100
    assert listening(response)
    assert store.shopping.docs == {}
    assert live.messages == []


# Who may call it


def test_another_skill_is_a_403(client: TestClient, store: FakeStore) -> None:
    response = post(client, body(add_item("milk"), application_id="amzn1.ask.skill.someone-else"))

    assert response.status_code == 403
    assert store.shopping.docs == {}


def test_without_a_skill_id_alexa_isnt_set_up(
    store: FakeStore, clock: Clock, live: FakeLive, amazon: FakeAmazon
) -> None:
    client = make_client(store, clock, live, amazon, skill_id=None)

    response = post(client, body(add_item("milk")))

    assert response.status_code == 503
    assert response.json()["detail"] == "Alexa isn't set up yet."
    assert store.shopping.docs == {}


def test_without_a_signature_its_a_400_even_before_alexa_is_set_up(
    store: FakeStore, clock: Clock, live: FakeLive, amazon: FakeAmazon
) -> None:
    # So the deployed endpoint can be checked before the skill exists.
    client = make_client(store, clock, live, amazon, skill_id=None)

    assert post(client, body(add_item("milk")), signature=None).status_code == 400


# The checks Amazon requires


def assert_refused(response: Any, store: FakeStore) -> None:
    assert response.status_code == 400, response.text
    assert store.shopping.docs == {}


def test_no_signature_is_a_400(client: TestClient, store: FakeStore) -> None:
    assert_refused(post(client, body(add_item("milk")), signature=None), store)


def test_no_cert_url_is_a_400(client: TestClient, store: FakeStore) -> None:
    assert_refused(post(client, body(add_item("milk")), cert_url=None), store)


@pytest.mark.parametrize("signature", ["not base64!", base64.b64encode(b"x" * 256).decode()])
def test_a_bad_signature_is_a_400(client: TestClient, store: FakeStore, signature: str) -> None:
    assert_refused(post(client, body(add_item("milk")), signature=signature), store)


def test_a_signature_by_another_key_is_a_400(client: TestClient, store: FakeStore) -> None:
    raw = body(add_item("milk"))

    assert_refused(post(client, raw, signature=sign(raw, _key())), store)


def test_a_body_changed_after_signing_is_a_400(client: TestClient, store: FakeStore) -> None:
    raw = body(add_item("milk"))
    signature = sign(raw)

    assert_refused(post(client, raw.replace(b"milk", b"gin!"), signature=signature), store)


@pytest.mark.parametrize(
    "url",
    [
        "https://s3.amazonaws.com/echo.api/echo-api-cert.pem",
        "https://s3.amazonaws.com:443/echo.api/echo-api-cert.pem",
        "https://S3.AMAZONAWS.COM/echo.api/echo-api-cert.pem",
        "https://s3.amazonaws.com/echo.api/../echo.api/echo-api-cert.pem",
        "HTTPS://s3.amazonaws.com/echo.api/echo-api-cert.pem",
    ],
)
def test_cert_urls_amazon_allows(url: str) -> None:
    assert valid_cert_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "http://s3.amazonaws.com/echo.api/echo-api-cert.pem",
        "https://notamazon.com/echo.api/echo-api-cert.pem",
        "https://s3.amazonaws.com.evil.example/echo.api/echo-api-cert.pem",
        "https://s3.amazonaws.com/EcHo.aPi/echo-api-cert.pem",
        "https://s3.amazonaws.com/invalid.path/echo-api-cert.pem",
        "https://s3.amazonaws.com/echo.api/../invalid.path/echo-api-cert.pem",
        "https://s3.amazonaws.com:563/echo.api/echo-api-cert.pem",
        "https://user@s3.amazonaws.com/echo.api/echo-api-cert.pem",
        "",
    ],
)
def test_cert_urls_amazon_refuses(url: str) -> None:
    assert not valid_cert_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "http://s3.amazonaws.com/echo.api/echo-api-cert-12.pem",
        "https://notamazon.com/echo.api/echo-api-cert-12.pem",
        "https://s3.amazonaws.com/invalid.path/echo-api-cert-12.pem",
        "https://s3.amazonaws.com:563/echo.api/echo-api-cert-12.pem",
    ],
)
def test_a_request_with_a_refused_cert_url_is_a_400_and_nothing_is_fetched(
    client: TestClient, store: FakeStore, amazon: FakeAmazon, url: str
) -> None:
    amazon.chains[url] = amazon.chains[CERT_URL]

    assert_refused(post(client, body(add_item("milk")), cert_url=url), store)
    assert amazon.fetched == []


@pytest.mark.parametrize(
    "certificate",
    [
        leaf(not_after=START - timedelta(seconds=1)),
        leaf(not_before=START + timedelta(seconds=1)),
        leaf(names=["echo-api.example.com"]),
    ],
    ids=["expired", "not-yet-valid", "wrong-name"],
)
def test_a_certificate_out_of_date_or_for_another_name_is_a_400(
    client: TestClient, store: FakeStore, amazon: FakeAmazon, certificate: x509.Certificate
) -> None:
    amazon.chains[CERT_URL] = pem(certificate, INTERMEDIATE)

    assert_refused(post(client, body(add_item("milk"))), store)


def test_a_chain_not_to_the_trusted_roots_is_a_400(
    client: TestClient, store: FakeStore, amazon: FakeAmazon
) -> None:
    other_root_key = _key()
    other_intermediate = _cert("Test Intermediate", INTERMEDIATE_KEY, "Other Root", other_root_key, ca=True)
    amazon.chains[CERT_URL] = pem(leaf(), other_intermediate)

    assert_refused(post(client, body(add_item("milk"))), store)


def test_a_chain_missing_its_intermediate_is_a_400(
    client: TestClient, store: FakeStore, amazon: FakeAmazon
) -> None:
    amazon.chains[CERT_URL] = pem(leaf())

    assert_refused(post(client, body(add_item("milk"))), store)


def test_rubbish_at_the_cert_url_is_a_400(client: TestClient, store: FakeStore, amazon: FakeAmazon) -> None:
    amazon.chains[CERT_URL] = b"not a certificate"

    assert_refused(post(client, body(add_item("milk"))), store)


def test_the_cert_url_failing_is_a_400(client: TestClient, store: FakeStore, amazon: FakeAmazon) -> None:
    del amazon.chains[CERT_URL]

    assert_refused(post(client, body(add_item("milk"))), store)


@pytest.mark.parametrize("off_by", [timedelta(seconds=151), timedelta(seconds=-151)])
def test_a_timestamp_more_than_150_seconds_off_is_a_400(
    client: TestClient, store: FakeStore, off_by: timedelta
) -> None:
    assert_refused(post(client, body(add_item("milk"), timestamp=START + off_by)), store)


@pytest.mark.parametrize("off_by", [timedelta(seconds=150), timedelta(seconds=-150)])
def test_a_timestamp_within_150_seconds_is_fine(client: TestClient, off_by: timedelta) -> None:
    assert post(client, body(add_item("milk"), timestamp=START + off_by)).status_code == 200


def test_a_signed_body_that_isnt_json_is_a_400(client: TestClient, store: FakeStore) -> None:
    assert_refused(post(client, b"not json"), store)


def test_the_certificate_is_fetched_once_while_its_in_date(
    client: TestClient, clock: Clock, amazon: FakeAmazon
) -> None:
    post(client, body(add_item("milk", "r1")))
    clock.now += timedelta(days=1)
    post(client, body(add_item("bread", "r2"), timestamp=clock.now))

    assert amazon.fetched == [CERT_URL]


def test_a_cached_certificate_past_its_date_is_refused(
    client: TestClient, store: FakeStore, clock: Clock, amazon: FakeAmazon
) -> None:
    post(client, body(add_item("milk", "r1")))
    clock.now = START + timedelta(days=31)

    response = post(client, body(add_item("bread", "r2"), timestamp=clock.now))

    assert response.status_code == 400
    assert to_get(store) == ["Milk"]


# The interaction model


MODEL = Path(__file__).parent.parent / "alexa" / "interaction-model.en-GB.json"


def test_the_interaction_model_is_ready_for_the_console() -> None:
    model = json.loads(MODEL.read_text(encoding="utf-8"))["interactionModel"]["languageModel"]

    assert model["invocationName"] == "family hub"
    intents = {i["name"]: i for i in model["intents"]}
    for built_in in (
        "AMAZON.HelpIntent",
        "AMAZON.StopIntent",
        "AMAZON.CancelIntent",
        "AMAZON.FallbackIntent",
        "AMAZON.NavigateHomeIntent",
        "AMAZON.NoIntent",
    ):
        assert built_in in intents
    add_intent = intents["AddItemIntent"]
    assert [(s["name"], s["type"]) for s in add_intent["slots"]] == [("item", "AMAZON.SearchQuery")]
    assert {"add {item}", "put {item} on the list", "add {item} to the list"} <= set(add_intent["samples"])
    assert "and {item}" in add_intent["samples"]
    # While the skill keeps listening it asks for the item slot, so a bare "eggs" fills it.
    [slot] = add_intent["slots"]
    assert "{item}" in slot["samples"]
    assert {"that's all", "no thanks"} <= set(intents["DoneIntent"]["samples"])
    [dialog] = json.loads(MODEL.read_text(encoding="utf-8"))["interactionModel"]["dialog"]["intents"]
    assert dialog["name"] == "AddItemIntent"
    assert dialog["slots"][0]["name"] == "item"
    # The console only accepts slot samples alongside a dialog model that elicits the slot with a prompt.
    assert dialog["slots"][0]["elicitationRequired"] is True
    prompts = json.loads(MODEL.read_text(encoding="utf-8"))["interactionModel"]["prompts"]
    prompt_ids = {p["id"] for p in prompts}
    assert dialog["slots"][0]["prompts"]["elicitation"] in prompt_ids
    for sample in add_intent["samples"]:
        # A SearchQuery slot needs a carrier phrase alongside it.
        assert "{item}" in sample
        assert sample.replace("{item}", "").strip(), sample


def test_the_trusted_roots_include_the_roots_amazons_chain_ends_in() -> None:
    # Read from certifi's bundle on disk, so nothing is fetched.
    names = {root.subject.rfc4514_string() for root in trusted_roots()}

    assert "CN=Amazon Root CA 1,O=Amazon,C=US" in names


def test_every_done_phrase_also_ends_when_heard_as_the_item() -> None:
    # While the item slot is asked for, a DoneIntent phrase can come as the item instead.
    model = json.loads(MODEL.read_text(encoding="utf-8"))["interactionModel"]["languageModel"]
    [done] = [i for i in model["intents"] if i["name"] == "DoneIntent"]

    assert {match_name(sample) for sample in done["samples"]} <= GOODBYES


def test_every_remove_sample_is_recognised_as_a_removal_by_either_path() -> None:
    # RemoveItemIntent's samples, and the same words heard as AddItemIntent's item, find the item.
    model = json.loads(MODEL.read_text(encoding="utf-8"))["interactionModel"]["languageModel"]
    [remove] = [i for i in model["intents"] if i["name"] == "RemoveItemIntent"]

    assert [(s["name"], s["type"]) for s in remove["slots"]] == [("item", "AMAZON.SearchQuery")]
    assert not remove["slots"][0].get("samples")
    assert {"remove {item}", "delete {item}", "take {item} off the list", "cross off {item}"} <= set(
        remove["samples"]
    )
    for sample in remove["samples"]:
        assert "{item}" in sample
        assert removal(sample.replace("{item}", "oat milk")) == "oat milk", sample
        if not sample.startswith(("and ", "also ")):
            assert removal("and " + sample.replace("{item}", "oat milk")) == "oat milk", sample


def test_help_mentions_removing(client: TestClient) -> None:
    response = post(client, body(intent("AMAZON.HelpIntent"), new=False))

    assert speech(response) == (
        "Say what to add, like milk, or remove milk to take it off. Say that's all when you're done."
    )
