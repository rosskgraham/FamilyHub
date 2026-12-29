# Timers and alarms mockups

Timers and alarms on the Hub (AB#148). `timers.html` draws each screen at 1920×1080 over the screenshot test images
(`app/e2e/__screenshots__/today.png`, `today-evening.png` and `sleep.png`), so the new parts sit on the real screen. The
panel looks and closes like the Heating and Weather panels (`design/mockups/heating/`, `design/mockups/weather/`). The
timers and alarms are sample data. A draft for refinement: nothing here is decided until the card says so.

| File | Screen |
| --- | --- |
| `timers-a.png` | A · The timer button in the header, between the date and the heating, with nothing running |
| `timers-b.png` | B · Timers running: the soonest counts down in the header, with its name and how many more |
| `timers-c.png` | C · The Timers panel: presets, your own minutes, a name, and the running timers with +1 min and Stop |
| `timers-d.png` | D · A finished timer fills the screen and chimes until Stop, with +1 min |
| `timers-e.png` | E · An alarm ringing in Sleep hours, in the Sleep colours |
| `timers-f.png` | F · Alarms, the panel's second tab: a time, the days and a name (Evening theme) |
| `timers-g.png` | G · The header while a timer rings (Evening theme) |

Render the PNGs again after changing `timers.html`: open it in Chromium and screenshot each `.frame`.

`timers-hours.html` is the mockup for AB#211, timers set in hours and minutes (approved). Render it the same way.

| File | Screen |
| --- | --- |
| `timers-h.png` | H · The Timers panel with an hours and a minutes stepper, Start under the name, and timers of 10 min, 1 h 30 min and 5 h running |
| `timers-i.png` | I · The header while a 5 hour timer is the soonest |
