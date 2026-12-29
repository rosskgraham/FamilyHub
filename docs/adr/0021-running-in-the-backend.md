# Running: athletes, events and results live in the backend, as operations like the Meals

The Running section (Feature #212) keeps athletes' results at events, for every phone in the Household to read and add to. They're kept in the backend (ADR 0010), in Cosmos DB's existing `lists` container, in a partition of their own (`listId` `running`), changed by operations through `POST /running/operations` and caught up with `GET /running?after=n`: the same counter-and-log pattern as the Meals (ADR 0017), and `backend/familyhub_api/running.py` is written to be read beside `meals.py`.

- **Operations with ids made on the device.** An operation sent twice changes nothing the second time, and the log says who sent each. A batch with a bad operation, or a result for an athlete or event that was never added (here or earlier in the batch), is refused with a 422 and none of it is applied. Live updates send `{"list": "running", "seq": n}`.
- **Athletes are Running's own.** An athlete has a name and, if they have an account, a Member id (ADR 0014), so the family app can open on them. The backend knows Members' ids but not their names, and a younger athlete may have no account. Athletes can be added and renamed; an athlete's Member link can't be changed and athletes can't be removed yet.
- **Events are shared by every athlete.** An event has a name, a kind (`time`, where lower wins, or `distance`, where higher wins, which covers heights), an optional spec in free text (such as 84cm or 4kg) and a place (`outdoor`, `indoor` or `road`). There is no built-in list: events are added when first needed. Events can only be added for now.
- **Results can be added, changed and removed.** A result has an athlete, an event, a mark that's more than zero (seconds for a time, metres for a distance), a date (the Household's local date as YYYY-MM-DD, never interpreted by the server), and an optional meeting and age group such as U16. A removed result is flagged as a removed marker in the catch-up, as a removed meal is, and never comes back.
- **Personal bests are worked out, never stored.** Every result is kept, and the family app finds each PB from them (lowest time or highest distance). The backend stays simple and a corrected or removed result can't leave a stale PB behind.
- **Typed in only.** Power of 10's terms forbid bots and building a database from the site, so nothing is imported from it. Results are entered by hand.
- **Anyone in the Household can change anything,** as with the Meals. An account outside the Household gets a 403.

## Considered Options

- **A container of their own:** a new Bicep resource and its own share of the free tier's throughput, for data that fits the lists' pattern exactly.
- **Storing PBs:** faster to read, but a second copy to keep right whenever a result is changed or removed.
- **Athletes as the Household's Members only:** the backend has no Members' names, and an athlete without an account couldn't be kept.
