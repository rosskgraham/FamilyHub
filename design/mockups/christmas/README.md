# Christmas countdown mockups

A countdown to Christmas in the header, from 1 to 25 December (AB#156, a from-kids idea). `christmas.html` draws each
screen at 1920×1080 over the Today view's screenshot test images (`app/e2e/__screenshots__/today.png` and
`today-evening.png`), with the header drawn again in HTML using `Header.svelte`'s sizes, so the space it has is the real
one. An icon and the number of days, no words: the header has about 150px between the Timer button and the heating on
a Wednesday, the widest weekday. A draft for refinement: nothing here is decided until the card says so.

| File | Screen |
| --- | --- |
| `christmas-a.png` | A · A tree and the days to Christmas, Day theme |
| `christmas-b.png` | B · Santa and the days to Christmas, Day theme |
| `christmas-c.png` | C · The tree in the Evening, on a Wednesday (4px to spare with the sample heating and weather) |
| `christmas-d.png` | D · Santa in the Evening, on a Wednesday |
| `christmas-e.png` | E · A timer running: the countdown steps aside until no timer runs (recommended) |
| `christmas-f.png` | F · A timer running with the countdown kept: the timer's name is cut short (not recommended) |
| `christmas-g.png` | G · 1 December (24), Christmas Eve (1), Christmas Day with "Today" or the icon alone, and 26 December (gone) |

Render the PNGs again after changing `christmas.html`: open it in Chromium and screenshot each `.frame`.
