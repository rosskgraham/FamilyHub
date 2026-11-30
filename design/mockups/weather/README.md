# Weather forecast mockups

The forecast opened by tapping the weather in the header (AB#129). `weather.html` draws each screen at 1920×1080 over
the Today view's screenshot test images (`app/e2e/__screenshots__/today.png` and `today-evening.png`), so the panel sits
on the real screen. It looks and closes like the Heating panel (`design/mockups/heating/`). The forecast is sample data.

| File | Screen |
| --- | --- |
| `weather-a.png` | A · The Weather panel: now, the next 12 hours, the next 7 days (recommended) |
| `weather-b.png` | B · The same in the Evening theme |

Ross chose A (30 Nov 2026), built in AB#129. C, a smaller option (today every 3 hours and 3 days), was not chosen; its image isn't kept, but `weather.html` still draws it.

Render the PNGs again after changing `weather.html`: open it in Chromium and screenshot each `.frame`.
