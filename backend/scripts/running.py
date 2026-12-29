"""Checks Running's athletes, events and results on the backend by hand (#215).

    uv run python scripts/running.py member list      # a browser opens: sign in with Google
    uv run python scripts/running.py hub list         # signed in as the Hub
    uv run python scripts/running.py member check ATHLETE EVENT KIND PLACE MARK DATE

list shows what's kept, as a device starting from nothing would get it.

check adds the athlete and the event if there's none of that name yet, adds a result, reads everything back
to see it came through, sends the add again to see it changes nothing, and removes the result. The athlete and
the event stay. Every name and number comes from the command line, so none is written here:

    ATHLETE  the athlete's name
    EVENT    the event's name
    KIND     time or distance
    PLACE    outdoor, indoor or road
    MARK     seconds for a time, metres for a distance
    DATE     YYYY-MM-DD

It signs in as scripts/whoami.py does, with the same environment variables.
"""

import json
import sys
import uuid
from typing import Any

from shopping import Api as ShoppingApi
from whoami import hub_token, member_token, setting


class Api(ShoppingApi):
    def send(self, *operations: dict[str, Any]) -> list[dict[str, Any]]:
        status, body = self.call("POST", "/running/operations", {"operations": list(operations)})
        if status != 200:
            sys.exit(f"POST running operations: {status} {body}")
        return body["results"]

    def running(self, after: int = 0) -> dict[str, Any]:
        status, body = self.call("GET", f"/running?after={after}")
        if status != 200:
            sys.exit(f"GET running: {status} {body}")
        return body


def op(operation_type: str, /, **fields: Any) -> dict[str, Any]:
    return {"id": str(uuid.uuid4()), "type": operation_type} | fields


def check(api: Api, athlete: str, event: str, kind: str, place: str, mark: float, day: str) -> int:
    """Adds a result for the athlete at the event, checks it, and removes it. Returns how many failed."""
    failures = 0

    def expect(what: str, ok: bool, got: Any) -> None:
        nonlocal failures
        failures += 0 if ok else 1
        print(f"{'ok  ' if ok else 'FAIL'} {what}" + ("" if ok else f": got {got}"))

    kept = api.running()
    print(f"Running is at {kept['seq']}.")
    athlete_id = next((a["id"] for a in kept["athletes"] if a["name"] == athlete), None)
    event_id = next(
        (e["id"] for e in kept["events"] if (e["name"], e["kind"], e["place"]) == (event, kind, place)), None
    )
    operations = []
    if athlete_id is None:
        athlete_id = str(uuid.uuid4())
        operations.append(op("add_athlete", athlete_id=athlete_id, name=athlete))
    if event_id is None:
        event_id = str(uuid.uuid4())
        operations.append(op("add_event", event_id=event_id, name=event, kind=kind, place=place))
    result_id = str(uuid.uuid4())
    added = op(
        "add_result", result_id=result_id, athlete_id=athlete_id, event_id=event_id, mark=mark, date=day
    )
    operations.append(added)
    results = api.send(*operations)
    expect("everything sent changed something", all(r["changed"] for r in results), results)

    caught_up = api.running(kept["seq"])
    found = {r["id"]: r for r in caught_up["results"]}.get(result_id, {})
    expect(
        "the catch-up has the result, with its mark and date",
        (found.get("mark"), found.get("date")) == (mark, day),
        found,
    )
    expect(
        "the catch-up has the athlete", any(a["id"] == athlete_id for a in api.running()["athletes"]), None
    )
    expect("the catch-up has the event", any(e["id"] == event_id for e in api.running()["events"]), None)
    again = api.send(added)
    expect(
        "sending the add again gets the same answer and changes nothing",
        again == results[-1:] and api.running()["seq"] == caught_up["seq"],
        again,
    )

    api.send(op("remove_result", result_id=result_id))
    after = api.running(caught_up["seq"])
    expect(
        "the result is removed",
        any(r["id"] == result_id and r["removed"] for r in after["results"]),
        after,
    )
    print("All good." if failures == 0 else f"{failures} failed.")
    return failures


def main() -> None:
    args = sys.argv[1:]
    usage = (
        "Usage: running.py member|hub list | running.py member|hub check ATHLETE EVENT KIND PLACE MARK DATE"
    )
    if len(args) < 2 or args[0] not in ("member", "hub") or args[1] not in ("list", "check"):
        sys.exit(usage)
    if args[1] == "check" and len(args) != 8:
        sys.exit(usage)
    tenant_id = setting("FAMILYHUB_ENTRA_TENANT_ID")
    authority = f"https://{setting('FAMILYHUB_ENTRA_SUBDOMAIN')}.ciamlogin.com/{tenant_id}"
    result = (member_token if args[0] == "member" else hub_token)(
        authority, setting("FAMILYHUB_API_CLIENT_ID")
    )
    if "access_token" not in result:
        sys.exit(f"Signing in failed: {result.get('error')}: {result.get('error_description')}")
    api = Api(setting("FAMILYHUB_API_URL").rstrip("/"), result["access_token"])
    if args[1] == "list":
        print(json.dumps(api.running(), indent=2))
        return
    athlete, event, kind, place, mark, day = args[2:]
    sys.exit(1 if check(api, athlete, event, kind, place, float(mark), day) else 0)


if __name__ == "__main__":
    main()
