"""The FastAPI app. It runs as a plain FastAPI service locally and in the tests, and on Azure Functions Flex
Consumption through function_app.py (ADR 0011)."""

import asyncio
import json
import logging
import os
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from urllib.parse import parse_qs, urlencode

from azure.cosmos.exceptions import CosmosHttpResponseError
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from pydantic import BaseModel

from familyhub_api import alexa
from familyhub_api.accounts import CosmosAccounts
from familyhub_api.auth import (
    SESSION_PREFIX,
    Accounts,
    Caller,
    EntraSettings,
    SignIn,
    TokenChecker,
    bearer_token,
)
from familyhub_api.cosmos_lists import CosmosLists
from familyhub_api.hub_version import HubVersion, HubVersions, ReportedVersion
from familyhub_api.ideas import (
    Board,
    BoardUnavailable,
    Ideas,
    IdeaShown,
    NewIdea,
    NotAnIdea,
    NotFound,
    Votes,
    board_from_environment,
)
from familyhub_api.lists import MOST_REGULARS, Applied, Busy, Item, Lists, Operations, ShopShown, Store
from familyhub_api.live import Live, WebPubSubLive
from familyhub_api.meals import MEALS, Meal, MealOperations, Meals, PlanDay, UnknownMeal
from familyhub_api.photo_blobs import AzurePhotoBlobs, PhotoBlobs
from familyhub_api.photos import (
    PHOTOS,
    BadPhoto,
    Duplicate,
    Photo,
    PhotoOperations,
    Photos,
    TooBig,
    TooMany,
    Upload,
    UploadRequest,
)
from familyhub_api.running import RUNNING, Athlete, Event, Result, Running, RunningOperations, Unknown
from familyhub_api.sessions import Sessions, SignInRefused, sessions_from_environment
from familyhub_api.todos import TODOS, Todo, TodoOperations, Todos

SHOPPING = "shopping"

logger = logging.getLogger(__name__)

# When this process started. Flex Consumption scales to zero after a quiet spell, so a new value here means
# the request had a cold start. That's how slice 1 measures how long Flex waits before scaling to zero.
_STARTED_AT = datetime.now(UTC)
_STARTED_MONOTONIC = time.monotonic()

# The longest /health waits for the Hub's version. Cosmos DB's SDK can take over 90 seconds to give up.
VERSION_READ_SECONDS = 3.0


class Health(BaseModel):
    status: str
    started_at: datetime
    uptime_seconds: float
    # The release the Hub last said it runs (#188). None if it never has, or that can't be read right now.
    hub: HubVersion | None


class Me(BaseModel):
    kind: Literal["member", "hub"]
    member_id: str | None


class AppliedOperations(BaseModel):
    results: list[Applied]


class LiveConnection(BaseModel):
    # A Web PubSub client URL, with an access token that lasts an hour. Ask for a new one to reconnect.
    url: str


class SessionCode(BaseModel):
    code: str


class SessionAnswer(BaseModel):
    # A Member gets a session token, and who they are: their Object ID, which the app keeps its copy of the
    # list under, and their names from the ID token. Anyone else gets their email address, for screen B, and
    # no session.
    kind: Literal["member", "refused"]
    token: str | None = None
    email: str | None = None
    object_id: str | None = None
    name: str | None = None
    given_name: str | None = None


class ChangedMeals(BaseModel):
    """The meals and plan days changed after the number asked for (#97)."""

    meals: list[Meal]
    plan: list[PlanDay]
    # Ask for everything after this next time.
    seq: int


class ChangedRunning(BaseModel):
    """The athletes, events and results changed after the number asked for (#215)."""

    athletes: list[Athlete]
    events: list[Event]
    results: list[Result]
    # Ask for everything after this next time.
    seq: int


class ChangedPhotos(BaseModel):
    """The photos changed after the number asked for (#143)."""

    photos: list[Photo]
    # Ask for everything after this next time.
    seq: int


class ChangedTodos(BaseModel):
    """The To-dos changed after the number asked for (#118)."""

    todos: list[Todo]
    # Ask for everything after this next time.
    seq: int


class ChangedItems(BaseModel):
    items: list[Item]
    # The shops changed after the number asked for, each with its learned walking order (#84).
    shops: list[ShopShown]
    # Ask for everything after this next time.
    seq: int


class SentIdea(BaseModel):
    # The card's id on the board.
    id: int


class IdeasShown(BaseModel):
    """Every idea sent from the Hub, and where it is now (#115)."""

    ideas: list[IdeaShown]


class RegularShown(BaseModel):
    name: str


class Regulars(BaseModel):
    """The Household's regulars, best first (#109)."""

    regulars: list[RegularShown]


def create_app(
    checker: TokenChecker | None = None,
    accounts: Accounts | None = None,
    store: Store | None = None,
    live: Live | None = None,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    allowed_origins: list[str] | None = None,
    sessions: Sessions | None = None,
    app_origins: list[str] | None = None,
    public_url: str | None = None,
    board: Board | None = None,
    photo_blobs: PhotoBlobs | None = None,
    alexa_skill_id: str | None = None,
    alexa_verifier: alexa.Verifier | None = None,
) -> FastAPI:
    """The app. Without a checker, accounts, store, live updates, sessions or the photos account, it makes
    them from the app settings, as in Azure."""
    if checker is None and (settings := EntraSettings.from_environment()) is not None:
        checker = TokenChecker(settings)
    if accounts is None:
        accounts = CosmosAccounts.from_environment()
    if store is None:
        store = CosmosLists.from_environment()
    if live is None:
        live = WebPubSubLive.from_environment()
    if sessions is None:
        sessions = sessions_from_environment(accounts)
    if app_origins is None:
        app_origins = _family_app_origins_from_environment()
    if public_url is None:
        public_url = _public_url_from_environment()
    if board is None:
        board = board_from_environment()
    if photo_blobs is None:
        photo_blobs = AzurePhotoBlobs.from_environment()
    if alexa_skill_id is None:
        alexa_skill_id = os.environ.get("ALEXA_SKILL_ID", "").strip()
    if alexa_verifier is None:
        alexa_verifier = alexa.Verifier(clock=clock)
    signed_in = SignIn(checker, accounts, sessions)
    lists = Lists(store, clock) if store is not None else None
    meals = Meals(store, clock) if store is not None else None
    running = Running(store, clock) if store is not None else None
    todos = Todos(store, clock) if store is not None else None
    hub_versions = HubVersions(store, clock) if store is not None else None
    ideas = Ideas(board) if board is not None else None
    photos = Photos(store, photo_blobs, clock) if store is not None and photo_blobs is not None else None

    def signing_in() -> Sessions:
        if sessions is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Signing in isn't set up yet.")
        return sessions

    def shared_lists() -> Lists:
        if lists is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The lists aren't set up yet.")
        return lists

    def shared_meals() -> Meals:
        if meals is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The lists aren't set up yet.")
        return meals

    def shared_running() -> Running:
        if running is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The lists aren't set up yet.")
        return running

    def shared_todos() -> Todos:
        if todos is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The lists aren't set up yet.")
        return todos

    def shared_photos() -> Photos:
        if photos is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Photos aren't set up yet.")
        return photos

    def the_hubs_ideas(caller: Annotated[Caller, Depends(signed_in)]) -> Ideas:
        # Only the Hub sends ideas, as it knows who's who at the wall and limits how many each sends.
        if caller.kind != "hub":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the Hub can send and read ideas.")
        if ideas is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Ideas aren't set up yet.")
        return ideas

    def the_hubs_version(caller: Annotated[Caller, Depends(signed_in)]) -> HubVersions:
        if caller.kind != "hub":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the Hub can report its version.")
        if hub_versions is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The lists aren't set up yet.")
        return hub_versions

    app = FastAPI(title="FamilyHub API", docs_url=None, redoc_url=None, openapi_url=None)
    # CORS for running the API on a PC (ALLOWED_ORIGINS). In Azure the Functions host answers the browser's
    # preflight itself, so CORS there is the function app's own setting, in infra/backend.bicep (AB#56); this
    # stays off there, as both at once would send the header twice. Bearer tokens only, never cookies.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins if allowed_origins is not None else _origins_from_environment(),
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        allow_credentials=False,
        max_age=3600,
    )

    @app.get("/health")
    async def health() -> Health:
        """Answers when the API is up, with the release the Hub last reported. Anyone can call it, and it says
        nothing about the Household."""
        hub = None
        if hub_versions is not None:
            try:
                # Waited for on the event loop, so waiting takes none of the threads other requests need.
                hub = await asyncio.wait_for(asyncio.wrap_future(hub_versions.last()), VERSION_READ_SECONDS)
            except Exception:
                # The API is still up, whatever's wrong with the store, or however long it takes.
                logger.warning("Couldn't read the Hub's version.", exc_info=True)
        return Health(
            status="ok",
            started_at=_STARTED_AT,
            uptime_seconds=round(time.monotonic() - _STARTED_MONOTONIC, 1),
            hub=hub,
        )

    @app.put("/hub/version", status_code=status.HTTP_204_NO_CONTENT)
    def report_version(
        body: ReportedVersion, versions: Annotated[HubVersions, Depends(the_hubs_version)]
    ) -> Response:
        """Keeps the release the Hub is running, for /health. Hub only."""
        with _unavailable_if_cosmos_fails():
            versions.report(body.version)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @app.get("/auth/sign-in")
    def sign_in(
        request: Request, sessions: Annotated[Sessions, Depends(signing_in)], return_to: str
    ) -> RedirectResponse:
        """Starts signing in to the FamilyHub tenant. It comes back to the family app at return_to, which must
        be one of its own addresses, so this can't send anyone elsewhere."""
        if return_to not in app_origins:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "That isn't the family app.")
        callback = f"{public_url or str(request.base_url).rstrip('/')}/auth/callback"
        return RedirectResponse(sessions.start(callback, return_to), status.HTTP_302_FOUND)

    @app.api_route("/auth/callback", methods=["GET", "POST"])
    async def callback(
        request: Request, sessions: Annotated[Sessions, Depends(signing_in)]
    ) -> RedirectResponse:
        """Where the tenant comes back to, posting a form (or in the query, for some errors). Goes on to the
        family app's /auth/done with a one-time code, or an error if nobody was signed in."""
        response = dict(request.query_params)
        if request.method == "POST":
            form = parse_qs((await request.body()).decode(errors="replace"))
            response |= {name: values[0] for name, values in form.items()}
        # Cosmos DB and the tenant are called synchronously, so off the event loop.
        return_to = await run_in_threadpool(sessions.return_to, response.get("state", ""))
        if return_to is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "This sign-in has run out. Start again.")
        try:
            answer = {"code": await run_in_threadpool(sessions.finish, response)}
        except SignInRefused as refused:
            answer = {"error": refused.error}
        except Exception:
            logger.warning("Couldn't finish signing in.", exc_info=True)
            answer = {"error": "failed"}
        # 303, so the browser goes on with a GET after the tenant's POST.
        return RedirectResponse(f"{return_to}/auth/done?{urlencode(answer)}", status.HTTP_303_SEE_OTHER)

    @app.post("/auth/session")
    def session(body: SessionCode, sessions: Annotated[Sessions, Depends(signing_in)]) -> SessionAnswer:
        """Swaps the one-time code from /auth/done for a session token. A code works once, for 2 minutes."""
        with _unavailable_if_cosmos_fails():
            signed = sessions.swap(body.code)
        if signed is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "That sign-in has run out. Sign in again.")
        return SessionAnswer(
            kind=signed.kind,
            token=signed.token,
            email=signed.email,
            object_id=signed.object_id,
            name=signed.name,
            given_name=signed.given_name,
        )

    @app.delete("/sessions/current", status_code=status.HTTP_204_NO_CONTENT)
    def end_session(request: Request, sessions: Annotated[Sessions, Depends(signing_in)]) -> Response:
        """Ends the session sending it, as when signing out. Ending one that's already gone is fine."""
        token = bearer_token(request)
        if not token.startswith(SESSION_PREFIX):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Only a session can be ended.")
        with _unavailable_if_cosmos_fails():
            sessions.end(token)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @app.get("/me")
    def me(caller: Annotated[Caller, Depends(signed_in)]) -> Me:
        """Who the caller is: a Member, by the id the Hub gave them, or the Hub itself."""
        return Me(kind=caller.kind, member_id=caller.member_id)

    @app.post("/lists/shopping/operations")
    def change_shopping(
        body: Operations,
        caller: Annotated[Caller, Depends(signed_in)],
        lists: Annotated[Lists, Depends(shared_lists)],
    ) -> AppliedOperations:
        """Applies a batch of operations to the Shopping list, in order. Sending one again does no harm."""
        by = caller.member_id if caller.kind == "member" and caller.member_id else "hub"
        changes: list[int] = []
        try:
            with _unavailable_if_cosmos_fails():
                return AppliedOperations(results=lists.apply(SHOPPING, body.operations, by, changes))
        finally:
            # Even when the batch failed partway, what was saved is worth telling the other devices about.
            if changes:
                _tell(live, SHOPPING, max(changes))

    @app.post("/alexa")
    async def alexa_request(request: Request) -> dict[str, Any]:
        """Answers the private "Family Hub" Alexa skill (ADR 0020). Anyone can reach it, so every request
        must be signed by Alexa, sent in the last 150 seconds and for the Household's skill (ALEXA_SKILL_ID):
        unsigned or out of date is a 400, another skill a 403. Alexa speaks the answer, so even Cosmos DB
        failing is a 200 that says so."""
        raw = await request.body()
        try:
            # The certificate may be fetched from Amazon, so off the event loop.
            await run_in_threadpool(
                alexa_verifier.check_signature,
                request.headers.get("SignatureCertChainUrl"),
                request.headers.get("Signature-256"),
                raw,
            )
            envelope = json.loads(raw)
            if not isinstance(envelope, dict):
                raise alexa.NotFromAlexa("The body isn't a request.")
            alexa_verifier.check_timestamp((envelope.get("request") or {}).get("timestamp"))
        except (alexa.NotFromAlexa, ValueError) as error:
            # The reason only, never the body.
            reason = str(error) if isinstance(error, alexa.NotFromAlexa) else "The body isn't JSON."
            logger.warning("Refused an Alexa request: %s", reason)
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "That isn't a request from Alexa.") from error
        if not alexa_skill_id:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Alexa isn't set up yet.")
        if alexa.application_id(envelope) != alexa_skill_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "That isn't the Household's skill.")
        lists = shared_lists()
        # The wall can show the Shopping list while someone adds to it by voice.
        if alexa.starts_session(envelope):
            await run_in_threadpool(_announce_alexa, live, "started")
        changes: list[int] = []
        try:
            answered = await run_in_threadpool(alexa.answer, envelope, lists, SHOPPING, changes)
        finally:
            if changes:
                await run_in_threadpool(_tell, live, SHOPPING, max(changes))
        if alexa.ends_session(envelope, answered):
            await run_in_threadpool(_announce_alexa, live, "ended")
        return answered

    @app.get("/live")
    def live_connection(caller: Annotated[Caller, Depends(signed_in)]) -> LiveConnection:
        """Where to connect for live updates: every connection hears {"list": ..., "seq": ...} when a list
        changes, and catches up from its last seq."""
        if live is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Live updates aren't set up yet.")
        try:
            return LiveConnection(url=live.client_url())
        except Exception as error:
            logger.warning("Couldn't get a Web PubSub client URL.", exc_info=True)
            unavailable = HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Can't reach live updates now.")
            raise unavailable from error

    @app.get("/lists/shopping/items")
    def shopping_items(
        caller: Annotated[Caller, Depends(signed_in)],
        lists: Annotated[Lists, Depends(shared_lists)],
        after: Annotated[int, Query(ge=0)] = 0,
    ) -> ChangedItems:
        """The Shopping list's items and shops changed after sequence number after, removed items as markers.
        From 0, what's still to get, what was ticked off in the last 10 minutes, and every shop."""
        with _unavailable_if_cosmos_fails():
            caught_up = lists.changed_since(SHOPPING, after)
        return ChangedItems(items=caught_up.items, shops=caught_up.shops, seq=caught_up.seq)

    @app.get("/lists/shopping/regulars")
    def shopping_regulars(
        caller: Annotated[Caller, Depends(signed_in)],
        lists: Annotated[Lists, Depends(shared_lists)],
        limit: Annotated[int, Query(ge=1, le=MOST_REGULARS)] = 20,
    ) -> Regulars:
        """The names bought most, and most recently, in the last 12 weeks, best first, each as last spelled.
        Leaves out what's on the list, what was ticked off in the last 10 minutes, and dont_suggest names."""
        with _unavailable_if_cosmos_fails():
            found = lists.regulars(SHOPPING, limit)
        return Regulars(regulars=[RegularShown(name=regular.name) for regular in found])

    @app.post("/lists/todos/operations")
    def change_todos(
        body: TodoOperations,
        caller: Annotated[Caller, Depends(signed_in)],
        todos: Annotated[Todos, Depends(shared_todos)],
    ) -> AppliedOperations:
        """Applies a batch of operations to the To-dos, in order. Sending one again does no harm."""
        by = caller.member_id if caller.kind == "member" and caller.member_id else "hub"
        changes: list[int] = []
        try:
            with _unavailable_if_cosmos_fails():
                return AppliedOperations(results=todos.apply(body.operations, by, changes))
        finally:
            if changes:
                _tell(live, TODOS, max(changes))

    @app.get("/lists/todos/items")
    def todo_items(
        caller: Annotated[Caller, Depends(signed_in)],
        todos: Annotated[Todos, Depends(shared_todos)],
        after: Annotated[int, Query(ge=0)] = 0,
    ) -> ChangedTodos:
        """The To-dos changed after sequence number after, removed ones as markers. From 0, the To-dos not
        done, and those ticked off in the last 10 minutes."""
        with _unavailable_if_cosmos_fails():
            caught_up = todos.changed_since(after)
        return ChangedTodos(todos=caught_up.todos, seq=caught_up.seq)

    @app.post("/meals/operations")
    def change_meals(
        body: MealOperations,
        caller: Annotated[Caller, Depends(signed_in)],
        meals: Annotated[Meals, Depends(shared_meals)],
    ) -> AppliedOperations:
        """Applies a batch of operations to the saved meals and the plan, in order. Sending one again does
        no harm. A plan naming a meal that was never added is refused, and then nothing in the batch is
        applied."""
        by = caller.member_id if caller.kind == "member" and caller.member_id else "hub"
        changes: list[int] = []
        try:
            with _unavailable_if_cosmos_fails():
                return AppliedOperations(results=meals.apply(body.operations, by, changes))
        except UnknownMeal as error:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from error
        finally:
            if changes:
                _tell(live, MEALS, max(changes))

    @app.get("/meals")
    def meals_changed(
        caller: Annotated[Caller, Depends(signed_in)],
        meals: Annotated[Meals, Depends(shared_meals)],
        after: Annotated[int, Query(ge=0)] = 0,
    ) -> ChangedMeals:
        """The meals and plan days changed after sequence number after, removed meals as markers. From 0, the
        meals not removed and the days with a meal planned, past ones included."""
        with _unavailable_if_cosmos_fails():
            caught_up = meals.changed_since(after)
        return ChangedMeals(meals=caught_up.meals, plan=caught_up.plan, seq=caught_up.seq)

    @app.post("/running/operations")
    def change_running(
        body: RunningOperations,
        caller: Annotated[Caller, Depends(signed_in)],
        running: Annotated[Running, Depends(shared_running)],
    ) -> AppliedOperations:
        """Applies a batch of operations to the athletes, events and results, in order. Sending one again
        does no harm. A result naming an athlete or event that was never added is refused, and then nothing
        in the batch is applied."""
        by = caller.member_id if caller.kind == "member" and caller.member_id else "hub"
        changes: list[int] = []
        try:
            with _unavailable_if_cosmos_fails():
                return AppliedOperations(results=running.apply(body.operations, by, changes))
        except Unknown as error:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from error
        finally:
            if changes:
                _tell(live, RUNNING, max(changes))

    @app.get("/running")
    def running_changed(
        caller: Annotated[Caller, Depends(signed_in)],
        running: Annotated[Running, Depends(shared_running)],
        after: Annotated[int, Query(ge=0)] = 0,
    ) -> ChangedRunning:
        """The athletes, events and results changed after sequence number after, removed results as
        markers. From 0, everything except removed results."""
        with _unavailable_if_cosmos_fails():
            caught_up = running.changed_since(after)
        return ChangedRunning(
            athletes=caught_up.athletes, events=caught_up.events, results=caught_up.results, seq=caught_up.seq
        )

    @app.post("/photos/uploads")
    def upload_photo(
        body: UploadRequest,
        caller: Annotated[Caller, Depends(signed_in)],
        photos: Annotated[Photos, Depends(shared_photos)],
    ) -> Upload:
        """A URL that can create the photo's blob, and nothing else, for 15 minutes; send add once it's
        uploaded. A photo already there (the same original, by its SHA-256) is a 409 with its id, but a
        deleted one is restored instead, and answers its id with no URL."""
        changes: list[int] = []
        try:
            with _unavailable_if_cosmos_fails(), _photo_refusals():
                return photos.request_upload(body, _by(caller), changes)
        finally:
            if changes:
                _tell(live, PHOTOS, max(changes))

    @app.post("/photos/operations")
    def change_photos(
        body: PhotoOperations,
        caller: Annotated[Caller, Depends(signed_in)],
        photos: Annotated[Photos, Depends(shared_photos)],
    ) -> AppliedOperations:
        """Applies a batch of add, delete and restore operations to the photos, in order. Sending one again
        does no harm. A new add whose blob is missing, over 3 MB or not a JPEG, whose original is already
        there, or that would go past 5,000 photos is refused, its blob deleted, and nothing in the batch is
        applied."""
        changes: list[int] = []
        try:
            with _unavailable_if_cosmos_fails(), _photo_refusals():
                return AppliedOperations(results=photos.apply(body.operations, _by(caller), changes))
        finally:
            if changes:
                _tell(live, PHOTOS, max(changes))

    @app.get("/photos")
    def photos_changed(
        caller: Annotated[Caller, Depends(signed_in)],
        photos: Annotated[Photos, Depends(shared_photos)],
        after: Annotated[int, Query(ge=0)] = 0,
    ) -> ChangedPhotos:
        """The photos changed after sequence number after, deleted and purged ones as markers with no URL,
        the rest each with a URL that reads it for an hour. From 0, the photos not deleted."""
        with _unavailable_if_cosmos_fails():
            caught_up = photos.changed_since(after)
        return ChangedPhotos(photos=caught_up.photos, seq=caught_up.seq)

    @app.post("/ideas", status_code=status.HTTP_201_CREATED)
    def send_idea(body: NewIdea, ideas: Annotated[Ideas, Depends(the_hubs_ideas)]) -> SentIdea:
        """Puts an idea or a bug report from the wall on the board, in New, tagged from-kids, and gives the
        card's id. Hub only."""
        with _unavailable_if_the_board_fails():
            return SentIdea(id=ideas.send(body))

    @app.put("/ideas/{work_item_id}/votes", status_code=status.HTTP_204_NO_CONTENT)
    def set_votes(
        work_item_id: int, body: Votes, ideas: Annotated[Ideas, Depends(the_hubs_ideas)]
    ) -> Response:
        """Sets an idea's "me too" count, as one "me too: N" tag on its card. Only for from-kids cards."""
        try:
            with _unavailable_if_the_board_fails():
                ideas.set_votes(work_item_id, body.count)
        except NotFound as error:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "There's no such card.") from error
        except NotAnIdea as error:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "That card wasn't sent from the Hub.") from error
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @app.get("/ideas")
    def list_ideas(ideas: Annotated[Ideas, Depends(the_hubs_ideas)]) -> IdeasShown:
        """Every from-kids card, with its column (Removed included) and when it last changed state."""
        with _unavailable_if_the_board_fails():
            return IdeasShown(ideas=ideas.list())

    return app


def purge_deleted_photos(
    store: Store | None = None,
    blobs: PhotoBlobs | None = None,
    live: Live | None = None,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> int:
    """The daily timer's work (function_app.py): purges the photos deleted more than 30 days ago, tells the
    devices, and says how many. Without a store or the photos account, it makes them from the app settings,
    and if they aren't set up, does nothing."""
    if store is None:
        store = CosmosLists.from_environment()
    if blobs is None:
        blobs = AzurePhotoBlobs.from_environment()
    if store is None or blobs is None:
        logger.info("Photos aren't set up, so there's nothing to purge.")
        return 0
    changes: list[int] = []
    try:
        return Photos(store, blobs, clock).purge(changes)
    finally:
        if changes:
            _tell(live, PHOTOS, max(changes))


def sweep_orphan_uploads(
    store: Store | None = None,
    blobs: PhotoBlobs | None = None,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> int:
    """The daily timer's second job (function_app.py): deletes uploads over 7 days old that never reached
    the photos log, and says how many. Does nothing if photos aren't set up."""
    if store is None:
        store = CosmosLists.from_environment()
    if blobs is None:
        blobs = AzurePhotoBlobs.from_environment()
    if store is None or blobs is None:
        logger.info("Photos aren't set up, so there's nothing to sweep.")
        return 0
    return Photos(store, blobs, clock).sweep_orphans()


def _by(caller: Caller) -> str:
    """Who sent a change: a Member's id, or hub."""
    return caller.member_id if caller.kind == "member" and caller.member_id else "hub"


@contextmanager
def _photo_refusals() -> Iterator[None]:
    """A photo already there is a 409 with its id; one that's missing, too big or not a JPEG a 422, or a 413
    when asking to upload one too big; and one past the cap a 507."""
    try:
        yield
    except Duplicate as error:
        detail = {"message": str(error), "photo_id": str(error.photo_id)}
        raise HTTPException(status.HTTP_409_CONFLICT, detail) from error
    except BadPhoto as error:
        detail = {"message": str(error), "photo_id": str(error.photo_id), "reason": error.code}
        code = (
            status.HTTP_413_CONTENT_TOO_LARGE
            if isinstance(error, TooBig)
            else status.HTTP_422_UNPROCESSABLE_CONTENT
        )
        raise HTTPException(code, detail) from error
    except TooMany as error:
        raise HTTPException(status.HTTP_507_INSUFFICIENT_STORAGE, str(error)) from error


def _origins_from_environment() -> list[str]:
    """The origins in ALLOWED_ORIGINS, comma-separated, which the Bicep fills in. None when it's unset."""
    return [origin.strip() for origin in os.environ.get("ALLOWED_ORIGINS", "").split(",") if origin.strip()]


def _family_app_origins_from_environment() -> list[str]:
    """Where signing in may return to: FAMILY_APP_ORIGINS, which the Bicep fills in, and on a PC the CORS
    origins too."""
    names = ("FAMILY_APP_ORIGINS", "ALLOWED_ORIGINS")
    return [
        origin.strip() for name in names for origin in os.environ.get(name, "").split(",") if origin.strip()
    ]


def _public_url_from_environment() -> str | None:
    """The API's own address, for the tenant to come back to. Azure sets WEBSITE_HOSTNAME. On a PC, it's
    the address the request came to."""
    hostname = os.environ.get("WEBSITE_HOSTNAME", "").strip()
    return f"https://{hostname}" if hostname else None


def _tell(live: Live | None, list_id: str, seq: int) -> None:
    """Tells the other devices the list changed. The save stands whatever happens here: a device that misses
    the message catches up when it next asks."""
    if live is None:
        return
    try:
        live.changed(list_id, seq)
    except Exception:
        # The message carries no item text, so neither does the failure.
        logger.warning("Couldn't tell clients the %s list changed, up to %s.", list_id, seq, exc_info=True)


def _announce_alexa(live: Live | None, state: str) -> None:
    """Tells the devices an Alexa conversation started or ended. Missing it costs no more than the wall not
    switching to the Shopping list."""
    if live is None:
        return
    try:
        live.alexa(state)
    except Exception:
        logger.warning("Couldn't tell clients an Alexa conversation %s.", state, exc_info=True)


@contextmanager
def _unavailable_if_the_board_fails() -> Iterator[None]:
    """Turns the board failing, or refusing the token, into a 503: not the Hub's fault, and worth retrying."""
    try:
        yield
    except BoardUnavailable as error:
        unavailable = HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Can't reach the board right now.")
        raise unavailable from error


@contextmanager
def _unavailable_if_cosmos_fails() -> Iterator[None]:
    """Turns Cosmos DB failing, or being too busy, into a 503: not the caller's fault, and worth retrying."""
    try:
        yield
    except (Busy, CosmosHttpResponseError) as error:
        unavailable = HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Can't reach the lists right now.")
        raise unavailable from error


app = create_app()
