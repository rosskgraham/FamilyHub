# Slow Settings mockups

The settings cog while Google is slow (AB#61). `slow-settings.html` draws each screen at 1920×1080 over the screenshot
test images (`app/e2e/__screenshots__/today.png` and `settings-household.png`). The PNGs are renders of it.

| File                 | Screen                                                             |
| -------------------- | ------------------------------------------------------------------ |
| `slow-settings-a.png` | A · The cog tapped, marked at once while Today is still on screen |
| `slow-settings-b.png` | B · Settings open, Google's Calendars and lists still loading     |

## Proposed (29 November 2026), not yet decided

- **A tap shows at once.** The tapped button in the bottom bar takes the selected look, with a thin bar along its foot,
  until the new page shows. For every tab, not only the cog.
- **Settings doesn't wait for Google.** The Calendars and task lists arrive after the page; until then each Calendar
  choice reads "Loading…" and can't be opened, and the Google line says the lists are loading.

Render the PNGs again after changing `slow-settings.html`: open it in Chromium and screenshot each `.frame`.
