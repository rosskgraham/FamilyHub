# Regulars mockups

Regulars at the wall (AB#110) and its planned meals' ingredients (AB#107), approved by Ross on 27 November 2026. A
snapshot of boards A to C from the design canvas: https://claude.ai/artifact/5eFssaa8viBkFq1j4LxWPe (boards D and E are
AB#111). The `.dc.html` files are the boards' sources, which render on the canvas. The built panel's screenshot tests
are `app/e2e/__screenshots__/regulars.png` and `regulars-evening.png`, beside the Shopping Section's `shopping.png`.

| File                | Board                                                  |
| ------------------- | ------------------------------------------------------ |
| `a-section.dc.html` | A · The Shopping Section: Regulars beside Add item     |
| `b-panel.dc.html`   | B · Regulars on the Hub: up to 24, three ticked, Add 3 |
| `c-planned.dc.html` | C · For planned meals, above the regulars              |

## Approved (27 November 2026)

- A Regulars button beside Add item opens a panel over the screen: up to 24 regulars, best first, nothing ticked.
- Tap to tick. "Add 3 to Shopping" adds each as its own item, closes the panel and says "Added 3 to Shopping".
- A long press asks "Stop suggesting Kitchen roll?" (Stop suggesting / Keep), as a remove asks at the wall. It comes
  back if anyone adds it again.
- Items already on the list aren't offered. Offline, the panel shows the last regulars fetched.

## Built differently

- Ticked tiles and the Add button use the Hub's ink colour, not the mockup's blue: the Hub's palette has no blue, and
  its tick boxes are ink in both themes.
- The question before stopping a suggestion is a small card over the panel, as the board's note describes but doesn't
  draw.

## Planned meals (AB#107, approved 27 November 2026)

- A "For planned meals" group above the regulars: the ingredients of the dinners planned for today and the next 6 days
  that aren't on the list, each labelled with its day and meal ("Tonight · Fajitas", "Sun · Roast chicken"), by day.
- An ingredient in two planned meals shows once, with the sooner day; one that's also a regular shows only here.
- Ticked and added with the panel's Add, like a regular. A long press does nothing special on a meal tile.

Built differently:

- Board C draws 8 meal tiles over 16 regulars. Ross chose (29 November 2026) to show every planned ingredient not on the
  list, with the panel scrolling and the regulars staying at up to 24.
- Ingredients show as they're written in the meal (often lower case), as the Meals Section shows them, where the
  board capitalises them.
