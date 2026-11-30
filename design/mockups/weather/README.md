# Weather forecast mockups

The forecast opened by tapping the weather in the header (AB#129). `weather.html` draws each screen at 1920×1080 over
the Today view's screenshot test images (`app/e2e/__screenshots__/today.png` and `today-evening.png`), so the panel sits
on the real screen. It looks and closes like the Heating panel (`design/mockups/heating/`). The forecast is sample data.

| File | Screen |
| --- | --- |
| `weather-a.png` | A · The Weather panel: now, the next 12 hours, the next 7 days (recommended) |
| `weather-b.png` | B · The same in the Evening theme |
| `weather-c.png` | C · A smaller option, for comparison: today every 3 hours, then 3 days |

Draft for refinement: which of A or C is built is Ross's call on the card.

Render the PNGs again after changing `weather.html`: open it in Chromium and screenshot each `.frame`.
