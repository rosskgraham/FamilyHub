# Energy mockups

Source files for the FamilyHub Energy Mockups design: https://claude.ai/artifact/Bc4q9HusqZVHkW77NC8U7H

An Energy Section and a Today view card for Intelligent Octopus Go: the price now, the next cheap time, Live demand, and each day's House use and Car charging. All screens are 1920×1080, in the Day theme, with the sample Household and the same time as the screenshot tests (08:15 on Wednesday 28 October 2026). The rates and usage are made up.

| File | Screen |
| --- | --- |
| `Main.dc.html` | A · Energy on Intelligent Octopus Go |
| `Today.dc.html` | C · Today view with an Energy card |
| `bill.html`, `bill-a.png` | This bill in place of Best time to run (AB#174), mockup A, drawn over the Energy screenshot |
| `car-page.html` | The Car page (AB#219), with the map and address, pre-heating (AB#220), and eleven tabs beside the longest messages, drawn over the Today screenshot |
| `car-range.html` | The car's range beside its battery on the Today view's Energy card and in Using now (AB#221), drawn over the screenshots |
| `lease-mileage.html` | The lease's mileage on the Car page's Mileage tile (AB#223), drawn over the Car screenshot |
| `charging-plan.html` | Octopus's planned Smart-charging slots on the Car page's Charging tile (AB#226), drawn over the Car screenshot |
| `canvas.json` | Board layout and titles for the design canvas |
| `notes.md` | How it works, where the data comes from, and what is still open |

The first design assumed the Agile tariff; it's in this folder's Git history. The live artifact is the source of truth, as with the other mockups. The `.dc.html` files use the design tool's template syntax and need its runtime, so they don't open directly.
