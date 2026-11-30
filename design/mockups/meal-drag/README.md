# Meal drag mockups

Dragging a saved meal from the grid onto a day to plan it (AB#136, under the Meal planner, AB#96). `meal-drag.html`
draws each screen at 1920×1080 over the Meals screenshot test images (`app/e2e/__screenshots__/meals.png` and
`meals-evening.png`), so the header and bottom bar are the real screen's, and redraws the Section from
`app/src/routes/meals/+page.svelte`'s styles. The PNGs are renders of it, with the screenshot test's sample meals.

| File              | Screen                                                      |
| ----------------- | ----------------------------------------------------------- |
| `meal-drag-a.png` | A · Picked up: the meal on a card above the finger          |
| `meal-drag-b.png` | B · Over a day: the day outlined, showing the meal it'll get |
| `meal-drag-c.png` | C · Dropped: the day planned, a note with Undo              |
| `meal-drag-d.png` | D · Over a day that already has a meal: "instead of"        |
| `meal-drag-e.png` | E · Dropped onto a planned day: replaced, with Undo         |
| `meal-drag-f.png` | F · Over a day, in the Evening theme                        |

## Proposed (30 November 2026)

Not yet approved: the card's open questions decide the behaviour, and the boards show the recommended answers.

- **Same layout.** Tapping a day still opens its picker, and tapping a meal still opens its editor. Drag is another
  way to plan, alongside them. The hints say so: "Tap a day, or drag a meal onto one" and "tap to edit, hold to drag".
- **A short hold picks a meal up**, so a tap still edits and a swipe still scrolls the grid. Its name lifts onto an ink
  card just above the finger, so the day under the finger stays readable, and its tile stays outlined where it was.
- **The day under the finger** gets a thick ink outline and shows the meal it'll get. Over a planned day it shows the
  old meal struck through under it: "instead of Fish pie".
- **Letting go on a day plans it**, as the picker does, and replaces a meal that was there. The day flashes, and a note
  says what happened, with Undo for a few seconds. Letting go anywhere else changes nothing.
- **Ink, not blue**, as the Hub's palette has no blue (as in the Meals and Regulars mockups' "Built differently").

Render the PNGs again after changing `meal-drag.html`: open it in Chromium and screenshot each `.frame`.
