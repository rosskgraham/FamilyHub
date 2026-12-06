"""The private "Family Hub" Alexa skill (#161, ADR 0020): checking a request came from Alexa, as Amazon's
"Host a custom skill as a web service" requires, and answering it, adding to the Shopping list through its
own operations.

Nothing here logs the request body, the item, or the Alexa user id.
"""

import base64
import logging
import posixpath
import threading
import urllib.request
import warnings
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlsplit
from uuid import UUID, uuid5

import certifi
from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.x509.verification import PolicyBuilder, Store

from familyhub_api.lists import Add, Lists, match_name

logger = logging.getLogger(__name__)

# The name Amazon's signing certificate must carry.
ALEXA_CERT_NAME = "echo-api.amazon.com"
# How far a request's timestamp may be from now, either way.
TIMESTAMP_TOLERANCE = timedelta(seconds=150)
# Who the Shopping list says added an item.
BY = "alexa"
# The longest an item can be (lists.ItemText).
MOST_CHARACTERS = 200
# The most a certificate chain fetched from Amazon may be.
MOST_CHAIN_BYTES = 64 * 1024

# Operation and item ids are made from the Alexa requestId, so a retried request is the same operation.
_OPERATION_IDS = UUID("6f0f3c1e-8d5a-4b8e-9a51-1c6d5e0a1601")
_ITEM_IDS = UUID("6f0f3c1e-8d5a-4b8e-9a51-1c6d5e0a1602")

ASK_WHAT = "What should I add to the Shopping list?"
COULDNT_REACH = "Sorry, I couldn't reach the Shopping list. Try again in a minute."


class NotFromAlexa(Exception):
    """The request failed one of the checks Amazon requires. The message says which, with nothing personal."""


def valid_cert_url(url: str) -> bool:
    """Whether a SignatureCertChainUrl is one Amazon allows: https, host s3.amazonaws.com, port 443 if given,
    and a path, once normalised, starting /echo.api/ (case-sensitive)."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return False
    if parts.scheme.lower() != "https" or parts.username is not None or parts.password is not None:
        return False
    if (parts.hostname or "").lower() != "s3.amazonaws.com" or port not in (None, 443):
        return False
    path = posixpath.normpath(parts.path) if parts.path else ""
    return path.startswith("/echo.api/")


def fetch_chain(url: str) -> bytes:
    """The certificate chain at an allowed URL, in PEM."""
    with urllib.request.urlopen(url, timeout=5) as response:  # noqa: S310 (the URL is checked first)
        return response.read(MOST_CHAIN_BYTES)


def trusted_roots() -> list[x509.Certificate]:
    """The roots in certifi's bundle (Mozilla's), which Amazon's chain ends in. Any that won't load are
    left out."""
    with open(certifi.where(), "rb") as bundle:
        blocks = bundle.read().split(b"-----END CERTIFICATE-----")
    roots = []
    for block in blocks:
        if b"-----BEGIN CERTIFICATE-----" not in block:
            continue
        try:
            # A few old roots have serial numbers cryptography warns about. They aren't Amazon's.
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                roots.append(x509.load_pem_x509_certificate(block + b"-----END CERTIFICATE-----\n"))
        except ValueError:
            continue
    return roots


@dataclass(frozen=True)
class _Checked:
    """A verified signing certificate's key, and when it's in date."""

    key: rsa.RSAPublicKey
    not_before: datetime
    not_after: datetime


class Verifier:
    """Checks a request was signed by Alexa. The fetch, the trusted roots and the clock can be swapped, so the
    tests sign with their own CA and nothing calls Amazon. Verified certificates are kept by URL until they
    run out."""

    def __init__(
        self,
        roots: Sequence[x509.Certificate] | None = None,
        fetch: Callable[[str], bytes] = fetch_chain,
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self._roots = list(roots) if roots is not None else None
        self._fetch = fetch
        self._clock = clock
        self._checked: dict[str, _Checked] = {}
        self._lock = threading.Lock()

    def check_signature(self, cert_url: str | None, signature: str | None, body: bytes) -> None:
        """Raises NotFromAlexa unless body is signed, in Signature-256, by the certificate at cert_url."""
        if not cert_url or not signature:
            raise NotFromAlexa("No signature.")
        if not valid_cert_url(cert_url):
            raise NotFromAlexa("The certificate URL isn't Amazon's.")
        try:
            signed = base64.b64decode(signature, validate=True)
        except ValueError as error:
            raise NotFromAlexa("The signature isn't base64.") from error
        key = self._key(cert_url)
        try:
            key.verify(signed, body, padding.PKCS1v15(), hashes.SHA256())
        except InvalidSignature as error:
            raise NotFromAlexa("The signature doesn't match.") from error

    def check_timestamp(self, timestamp: object) -> None:
        """Raises NotFromAlexa unless the request's timestamp is within 150 seconds of now."""
        if not isinstance(timestamp, str):
            raise NotFromAlexa("No timestamp.")
        try:
            sent = datetime.fromisoformat(timestamp)
        except ValueError as error:
            raise NotFromAlexa("The timestamp isn't a time.") from error
        if sent.tzinfo is None:
            raise NotFromAlexa("The timestamp has no time zone.")
        if abs(self._clock() - sent) > TIMESTAMP_TOLERANCE:
            raise NotFromAlexa("The timestamp is too far from now.")

    def _key(self, cert_url: str) -> rsa.RSAPublicKey:
        now = self._clock()
        with self._lock:
            checked = self._checked.get(cert_url)
        if checked is None or now > checked.not_after:
            checked = self._verify_chain(cert_url, now)
            with self._lock:
                self._checked[cert_url] = checked
        if not checked.not_before <= now <= checked.not_after:
            raise NotFromAlexa("The certificate is out of date.")
        return checked.key

    def _verify_chain(self, cert_url: str, now: datetime) -> _Checked:
        try:
            chain = x509.load_pem_x509_certificates(self._fetch(cert_url))
        except Exception as error:
            raise NotFromAlexa("Couldn't get the certificate.") from error
        leaf, intermediates = chain[0], chain[1:]
        if self._roots is None:
            self._roots = trusted_roots()
        # In date, for echo-api.amazon.com, and chaining to a trusted root.
        verifier = (
            PolicyBuilder()
            .store(Store(self._roots))
            .time(now)
            .build_server_verifier(x509.DNSName(ALEXA_CERT_NAME))
        )
        try:
            verifier.verify(leaf, intermediates)
        except Exception as error:
            raise NotFromAlexa("The certificate isn't Amazon's, or is out of date.") from error
        key = leaf.public_key()
        if not isinstance(key, rsa.RSAPublicKey):
            raise NotFromAlexa("The certificate's key isn't RSA.")
        return _Checked(key, leaf.not_valid_before_utc, leaf.not_valid_after_utc)


def application_id(envelope: dict[str, Any]) -> object:
    """The skill a request is for, from context.System.application.applicationId."""
    try:
        return envelope["context"]["System"]["application"]["applicationId"]
    except (KeyError, TypeError):
        return None


def answer(envelope: dict[str, Any], lists: Lists, list_id: str, changes: list[int]) -> dict[str, Any]:
    """Alexa's answer to a checked request. An add's sequence number goes in changes, to tell the devices."""
    request = envelope.get("request") or {}
    kind = request.get("type")
    if kind == "LaunchRequest":
        return _speak(ASK_WHAT, end=False)
    if kind == "SessionEndedRequest":
        return {"version": "1.0", "response": {}}
    if kind != "IntentRequest":
        return _speak("Sorry, I didn't catch that.", end=True)
    name = (request.get("intent") or {}).get("name")
    match name:
        case "AddItemIntent":
            return _add(request, lists, list_id, changes)
        case "AMAZON.HelpIntent":
            return _speak("You can say, add milk. What should I add?", end=False)
        case "AMAZON.StopIntent" | "AMAZON.CancelIntent" | "AMAZON.NavigateHomeIntent":
            return _speak("Okay.", end=True)
        case _:
            return _speak("I can only add to the Shopping list. Try, add milk.", end=False)


def _add(request: dict[str, Any], lists: Lists, list_id: str, changes: list[int]) -> dict[str, Any]:
    slot = ((request.get("intent") or {}).get("slots") or {}).get("item") or {}
    heard = slot.get("value")
    text = heard.strip()[:MOST_CHARACTERS].strip() if isinstance(heard, str) else ""
    if not text:
        return _speak("What should I add?", end=False)
    text = text[0].upper() + text[1:]
    request_id = str(request.get("requestId", ""))
    item_id = uuid5(_ITEM_IDS, request_id)
    try:
        # Already to get, and not added by this request when it was sent before: nothing is added.
        still_to_get = [
            item
            for item in lists.changed_since(list_id, 0).items
            if not item.ticked_off and not item.removed and item.id != item_id
        ]
        for item in still_to_get:
            if match_name(item.text) == match_name(text):
                return _speak(f"{item.text}'s already on the Shopping list.", end=True)
        add = Add(id=uuid5(_OPERATION_IDS, request_id), item_id=item_id, type="add", text=text)
        lists.apply(list_id, [add], BY, changes)
    except Exception as error:
        # The error's type only: its message could carry the item.
        logger.warning("Alexa couldn't reach the Shopping list (%s).", type(error).__name__)
        return _speak(COULDNT_REACH, end=True)
    return _speak(f"Added {text} to the Shopping list.", end=True)


def _speak(text: str, end: bool) -> dict[str, Any]:
    response: dict[str, Any] = {"outputSpeech": {"type": "PlainText", "text": text}, "shouldEndSession": end}
    if not end:
        response["reprompt"] = {"outputSpeech": {"type": "PlainText", "text": text}}
    return {"version": "1.0", "response": response}
