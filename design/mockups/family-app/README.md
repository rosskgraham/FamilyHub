# Family app mockups

The family app on a phone (AB#10, slice 3). `phone.html` draws each screen at 390×844, a common Android size, in the Hub's Day theme (light) and Evening theme (dark) from `app/src/lib/theme.ts`, which the app follows from the phone's setting. The PNGs are renders of it, light on the left and dark on the right. Sample items only.

| File          | Screen                                                     | Story     |
| ------------- | ---------------------------------------------------------- | --------- |
| `phone-a.png` | A · Sign in                                                | AB#56     |
| `phone-b.png` | B · Signed in with an account that isn't the Household's   | AB#56     |
| `phone-c.png` | C · The Shopping list                                      | AB#57     |
| `phone-d.png` | D · Adding, with the phone's keyboard up                   | AB#57     |
| `phone-e.png` | E · Changing an item, in place                             | AB#79     |
| `phone-f.png` | F · No signal, with changes waiting, and Undo after remove | AB#58     |
| `phone-g.png` | G · The sign-in has run out                                | AB#56, 58 |
| `phone-h.png` | H · Nothing to get                                         | AB#57     |
| `phone-i.png` | I · Sign out, from the circle                              | AB#56     |
| `phone-j.png` | J · Swiping to remove                                      | AB#79     |
| `phone-k.png` | K · Picking a shop                                         | AB#86     |
| `phone-l.png` | L · Sorted for a shop                                      | AB#86     |
| `phone-m.png` | M · Dragging an item                                       | AB#86     |
| `phone-n.png` | N · Adding a shop                                          | AB#86     |
| `phone-o.png` | O · To-dos, beside Shopping as tabs at the bottom          | AB#120    |
| `phone-p.png` | P · Adding a To-do, with a date and a repeat               | AB#120    |
| `phone-q.png` | Q · Picking a repeat                                       | AB#120    |
| `phone-r.png` | R · Swiping a repeating To-do: Skip this one or Stop       | AB#120    |
| `phone-s.png` | S · Sharing from the phone's photo app                     | AB#144    |
| `phone-t.png` | T · Adding, after a share                                  | AB#144    |
| `phone-u.png` | U · Added                                                  | AB#144    |
| `phone-v.png` | V · Add photos, from the app                               | AB#144    |
| `phone-w.png` | W · Already on the Hub                                     | AB#144    |
| `phone-x.png` | X · A HEIC photo, refused                                  | AB#144    |
| `phone-y.png` | Y · The Hub is full                                        | AB#144    |
| `phone-z.png` | Z · No signal                                              | AB#144    |
| `phone-aa.png` | AA · The Hub's photos                         | AB#147    |
| `phone-ab.png` | AB · Adding, with the Hub's photos below      | AB#147    |
| `phone-ac.png` | AC · One photo                                | AB#147    |
| `phone-ad.png` | AD · Deleted, with Undo                       | AB#147    |
| `phone-ae.png` | AE · No photos on the Hub yet                 | AB#147    |
| `phone-af.png` | AF · No signal, a delete waiting              | AB#147    |
| `phone-ag.png` | AG · Every N days, weeks or months            | AB#171    |
| `phone-ah.png` | AH · Regulars                                 | AB#111    |
| `phone-ai.png` | AI · Stopped suggesting, with Undo            | AB#111    |

## Decided (23 November 2026, with Ross)

- **Like the Hub's Shopping Section,** at a phone's size: items to get, then those ticked off in the last 10 minutes, struck through; a box to tick; "6 to get" under the heading.
- **The add box sits at the bottom,** where a thumb reaches it, and stays open after adding so several items go in one after another. A new item shows at the top straight away.
- **Tap the box to tick or untick. Tap the words to change the item, in its row; swipe it either way to remove it** (24 November 2026, AB#79, replacing a sheet from the bottom for both). Done, or tapping anywhere else, saves; Back cancels; clearing the text puts the old text back. Both swipe directions remove until there's a second use for a swipe. Swiping is the only way to remove, with no hint. The Hub keeps a tap anywhere to tick and a long press to remove, asking first, as a wall gets brushed past.
- **Removing doesn't ask first:** an Undo shows for a few seconds instead. The Hub asks Remove or Keep, as a wall gets brushed past.
- **Who's signed in is the circle at the top,** with their initial. Tapping it offers Sign out. It's one colour for everyone for now: Member colours live in the Hub's Settings, which the backend doesn't know.
- **No signal is a banner, not a block.** The list keeps working from the phone's copy; each waiting change is marked, and they send by themselves when the signal's back.
- **The logo gets an edge in the dark theme,** as its own dark tile nearly vanishes on the Evening background (seen on Ross's phone, AB#55).
- **A change made elsewhere just appears** (AB#59), at the Hub or on another phone, with no flash.

## Decided (24 November 2026, with Ross, AB#57)

- **A removed item waits on the phone until its Undo has gone,** then the remove is sent, or at once if the app is put away. Undo just puts it back, and nothing reaches the backend: the backend never brings a removed item back.
- **Signing out with changes still waiting warns, but doesn't block** (AB#58): the circle's menu says how many haven't sent yet. Signing out clears the list from the phone, so they're lost.
- **Newest at the top, and it stays there:** the order is the one items were added in, so ticking, unticking or changing an item doesn't move it.

## Decided (25 November 2026, with Ross, AB#84)

- **Sort by the shop you're in** (K to N). A pill under the count says how the list is sorted: Newest first, or a shop. The pick stays on this phone. With Newest first there are no handles, and the list is as in C.
- **Items the shop hasn't placed come first, under a "Not placed yet" divider,** newest first, then the rest under "In Aldi order" (L, chosen over a list with no dividers, as the divider says why an item is out of walking order).
- **Only the handle on the right drags,** so the words still edit and the row still swipes to remove. Dropping an item teaches the shop where it goes. Ticked-off items can't be dragged.
- **A shop is added from the picker** (N), for the whole Household, and is picked on this phone.

## Decided (27 November 2026, with Ross, AB#120)

- **To-dos beside Shopping, as tabs at the bottom** (O), rather than a switch under the heading. Approved as boards A to D of the To-dos mockup, drawn here as O to R.
- **Overdue (with how late), Today, No date, then each date coming up.** A repeating To-do shows once, at its current date, with its rule in words.
- **Add and change in a sheet** with Date and Repeat rows (P); the repeats are presets, worded from the date (Q). A repeat needs a date, so picking one fills in today.
- **Swiping a repeating To-do asks Skip this one or Stop repeating** (R); a one-off is removed with Undo.

## Decided (1 December 2026, with Ross, AB#144)

Approved as drawn: boards S to Z.

- **Photos is a third tab** (S to Z), beside Shopping and To-dos. For now its page is Add photos; #147 would add the Hub's photos to it.
- **One row per photo**, dated by when it was taken, saying how it's going: added, sending, waiting, already on the Hub, back on the Hub, or why it couldn't be added. A line above sums it up: green when all went, blue when some were already there, orange when some couldn't be added.
- **HEIC is refused with how to switch the camera off it** (X), as Ross chose for Feature #16. Other types get one line.
- **The Hub being full isn't queued** (Y): the photos are dropped from the phone, to share again after some are deleted.
- **No signal** (Z) uses Shopping's banner; photos wait in the phone's queue, already made smaller.

## Decided (2 December 2026, with Ross, AB#147)

Approved as drawn: boards AA to AF. A photo says "Added by you" for the phone's own Member and no name for anyone else (the backend knows ids, not names). Tiles load only as they scroll into view; thumbnails only later, if it feels heavy.

Boards AA to AF: the Hub's photos on the Photos tab, three across, newest taken first, under anything on its way; one photo opened with Delete; Delete with Undo for 8 seconds, sent at once, as at the wall (#146). See the notes under each board.

Render the PNGs again after changing `phone.html`: open it in Chromium and screenshot each screen's `.pair`.
