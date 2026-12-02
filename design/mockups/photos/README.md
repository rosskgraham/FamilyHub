# Photos mockups

The wall's Photos tab and slideshow (Feature #16), approved as drawn by Ross on 1 December 2026. `photos.html` draws
each screen at 1920×1080 over the Games screenshot test images (`app/e2e/__screenshots__/games.png` and
`games-evening.png`), so the tab sits on the real screen. The photos are drawn placeholders, never real photos, and the
names are the sample Household's. The PNGs are renders of it.

| File             | Screen                                              |
| ---------------- | --------------------------------------------------- |
| `photos-a.png`   | A · The Photos tab: newest first, and Slideshow     |
| `photos-b.png`   | B · One photo, opened from the grid                 |
| `photos-c.png`   | C · The slideshow playing, a portrait photo         |
| `photos-c2.png`  | C2 · The slideshow tapped: paused, with controls    |
| `photos-d.png`   | D · Deleted, with Undo                              |
| `photos-e.png`   | E · No photos yet                                   |
| `photos-f.png`   | F · The Photos tab in the Evening theme             |

## Approved (1 December 2026)

- **Photos is a tab after Ideas.** The bar still fits beside the sample data note with ten tabs.
- **The grid** shows square crops, six across, newest taken first, and scrolls. A tap opens one photo (B).
- **One photo** shows the whole photo fitted, when it was taken and who added it, Previous and Next, Slideshow from
  here, Delete and Close. Two minutes untouched goes back to Today, as every Section does.
- **No Today card**: the tab is the only way in.
- **The slideshow** fills the screen: a photo about every 10 seconds, shuffled, a portrait one on a blurred copy of
  itself, with a small clock in the corner. It never starts on its own. It stays on past the two-minute return to
  Today, and stops when it's closed or Sleep starts.
- **A tap on the slideshow** pauses it and shows Close, Play, when it was taken, who added it and where it is in the
  list, for a few seconds.
- **Delete** asks nothing: the photo goes from the wall and every phone at once, with Undo for a few seconds (D). It's
  gone for good after 30 days.
- **With no photos**, the tab says how to add them from the family app (E).

Render the PNGs again after changing `photos.html`: open it in Chromium and screenshot each `.frame`.
