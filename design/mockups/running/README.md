# Running mockups

The PB board in the family app (AB#215, Feature AB#212). `running.html` draws each screen at 390×844 in the Hub's Day
theme (light) and Evening theme (dark), as `design/mockups/family-app/phone.html` does. Running is a fourth tab, beside
Shopping, To-dos and Photos. The athletes (Alex and Sam), events and marks are made up.

| File | Screen |
| --- | --- |
| `running-a.png` | A · The PB board: one athlete, one card per event as run, a new PB in green |
| `running-b.png` | B · Switching athlete, or adding one, from the pill under the heading |
| `running-c.png` | C · An athlete with no results yet |
| `running-d.png` | D · Adding a result, saying at once whether it's a PB |
| `running-e.png` | E · Picking an event: this athlete's first, then the Household's, then Add an event |
| `running-f.png` | F · Adding an event: name, spec, which way is better, Outdoor, Indoor or Road |
| `running-g.png` | G · One event's results, newest first, each PB with how much it beat the last |
| `running-h.png` | H · Removing a result by swiping, with Undo |

## Decided (29 December 2026, with Ross, AB#215)

Approved as drawn: boards A to H.

- **Typed in only.** Power of 10's terms ban bots and scrapers and building a database from its content, and it has no
  API. Every result is stored; the PB per event is worked out from them.
- **Several athletes from the start.** Athletes are Running's own (a name, and the Member's account if they have one), as
  the backend knows Members' ids but not their names. Anyone in the Household can see and change every athlete's
  results.
- **No built-in list of events.** They're added as first needed and shared by every athlete. An event as run is its own
  event: a different spec (hurdle height, implement weight) or place (Outdoor, Indoor, Road) is a separate PB.
- **New PB stays green for 14 days.** Events most recently competed in come first.
- **"PB by …" on one event's results** is in the first stories; the chart waits for Progress per event.

Render the PNGs again after changing `running.html`: open it in Chromium and screenshot each screen's `.pair`.
