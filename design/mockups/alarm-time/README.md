# Alarm time mockups

Setting an alarm's time on the Alarms tab of the Timers panel (AB#173). `alarm-time.html` draws each screen at
1920×1080 over the screenshot test images (`app/e2e/__screenshots__/alarm-panel.png` and `alarm-panel-evening.png`),
replacing only the time stepper. The alarms are sample data. A draft for refinement: nothing here is decided until the
card says so.

| File | Screen |
| --- | --- |
| `alarm-time-a.png` | A · Hour and minute steppers side by side, in the same box as today's stepper (Day theme) |
| `alarm-time-b.png` | B · The same in the Evening theme |

Render the PNGs again after changing `alarm-time.html`: open it in Chromium and screenshot each `.frame`.
