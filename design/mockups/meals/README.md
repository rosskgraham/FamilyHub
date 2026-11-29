# Meals mockups

The meal planner (Feature #96), approved by Ross on 27 November 2026. A snapshot of boards A to G from the design
canvas: https://claude.ai/artifact/FZFKcD6vRouMZEUkuM71XA. Boards F and G, adding ingredients to Shopping, are for
AB#100. The `.dc.html` files are the boards' sources, which render on the
canvas. The built screens' screenshot tests are `app/e2e/__screenshots__/meals.png`, `meal-editor.png`, `meal-picker.png`, `meal-ingredients.png`,
`meal-added.png` and `today.png`, with their `-evening` versions.

| File                    | Board                                                          |
| ----------------------- | -------------------------------------------------------------- |
| `a-meals.dc.html`       | A · Meals: this week (AB#99) and the saved meals               |
| `b-edit.dc.html`        | B · Editing a meal: renaming an ingredient, the keyboard below |
| `c-saved.dc.html`       | C · Before the plan (AB#98 on its own): saved meals only       |
| `d-pick.dc.html`        | D · Planning a day: picking its meal (AB#99)                   |
| `e-today.dc.html`       | E · The Today view's dinner card (AB#99)                       |
| `f-ingredients.dc.html` | F · A meal's ingredients to add to Shopping (AB#100)           |
| `g-added.dc.html`       | G · Basket buttons on the week, and Added to Shopping (AB#100) |

## Approved (27 November 2026)

- A Meals tab after Shopping. The saved meals A–Z, three columns across the full width until AB#99 adds the week on the
  left. Each shows its name and "N ingredients · first three", or "No ingredients".
- Tap a meal to edit it. Add meal opens the same panel, empty, with the keyboard on the name.
- The editor sits over the Section, with the Hub's own keyboard below it. Tap an ingredient to rename it, × removes it,
  and Return on the last one opens a new ingredient, so a list can be typed in one go. Order is kept, as typed.
- Done saves, Cancel drops the changes, and Remove meal asks first and says which planned day goes empty.
- Offline, edits are queued and the meal shows "Saving…" until the backend has it, as Shopping items do.

## Approved for the plan (27 November 2026, AB#99)

- The week on the left: today and the next 6 days, rolling at midnight. Tapping a day opens the picker over the
  Section: the saved meals A–Z, the planned one marked. A tap plans it and closes the picker. Nothing planned clears
  the day, and New meal opens the editor, whose Done saves the meal and plans it for that day.
- The dinner card on the Today view, between Energy and To-dos, which shows 3 rows instead of 5: tonight's dinner,
  and tomorrow's underneath. A tap opens Meals.

## Approved for adding ingredients (27 November 2026, AB#100)

- A basket at the right end of each planned day whose meal has ingredients, and Add to Shopping in a saved meal's
  editor, open the meal's ingredients over the Section, in its order, nothing ticked, scrolling when they don't fit.
- An ingredient on the Shopping list already, and not ticked off there, says "On the list" and can't be ticked.
- Add N to Shopping adds the ticked ones as items of their own, closes the list and says "Added N to Shopping" for a
  few seconds. Cancel adds nothing.

## Built differently

- Add meal, Done and the ingredient being typed into use the Hub's ink colour, not the mockup's blue: the Hub's
  palette has no blue (as with Regulars, AB#110).
- The keyboard's Return key says "Next" in the editor, so it isn't confused with the panel's Done.
- The baskets, the ticked ingredients and Add N to Shopping use the Hub's ink colour, not the mockup's blue (AB#100).
- From the editor, the list has no day, and uses the ingredients as the editor shows them, unsaved edits included,
  without saving the meal.
