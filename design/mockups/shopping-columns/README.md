# Shopping columns mockups

The Shopping section's list in four columns that scroll up and down rather than sideways (AB#169).
`shopping-columns.html` draws each screen at 1920×1080 over the screenshot test image
(`app/e2e/__screenshots__/shopping.png`), replacing only the list and its count. The items are sample data. A draft for
refinement: nothing here is decided until the card says so.

| File | Screen |
| --- | --- |
| `shopping-columns-a.png` | A · 28 items: four columns of seven, nothing to scroll |
| `shopping-columns-b.png` | B · 38 items: columns of ten, the list scrolls up and down, a part row and a bar show there's more |

Render the PNGs again after changing `shopping-columns.html`: open it in Chromium and screenshot each `.frame`.
