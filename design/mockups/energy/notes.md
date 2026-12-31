# Energy: design notes

A design for an Energy Section and a Today view card. Mockups: [`canvas.json`](canvas.json) and the `.dc.html` files here, published at https://claude.ai/artifact/Bc4q9HusqZVHkW77NC8U7H.

## The idea

The Household is on Octopus's **Intelligent Octopus Go 12M Fixed** tariff: two prices fixed for 12 months, an Off-peak rate from 23:30 to 05:30 and a Peak rate the rest of the day. Octopus also schedules the car's charging, through Škoda's connection to the car, and a Smart-charging slot outside the Off-peak window makes the whole house cheap while it lasts. The Hub shows whether electricity is cheap now, when it next will be, what the house is using right now, what each day cost, split into House use and Car charging, and the bill so far.

## Decided

- **An Energy Section plus a card on the Today view** (31 October 2026).
- **The Car's share comes from the Zappi**, not from Octopus. Octopus only sees the meter, which can't tell the car from the kettle. The car's own app (Škoda) has no official API, and the unofficial one doesn't report energy charged, so it isn't used.
- **No Home Mini.** Live demand comes from the Zappi's grid clamp instead.
- **The Hub only reports.** It doesn't control the Zappi or the car's charging; Octopus and the myenergi app do that.
- **Costs are usage only**, without the standing charge, for Today and Yesterday. This bill is the exception: it includes the standing charge and VAT, so it matches the bill (AB#174, 20 December 2026).
- **Best time to run is gone** (AB#174, 20 December 2026). It said nearly the same thing every day, the Off-peak window, which Next cheap already shows. This bill ([mockup A](bill.html), [`bill-a.png`](bill-a.png)) takes its place.
- **Brought forward** to milestone 11, before the Pi, to build while the hardware is on order.
- **Intelligent Octopus Go, not Agile** (31 October 2026). The first design assumed Agile, with a price for every Half-hour. With two fixed rates, a price chart and Price bands say nothing, so the Section now shows Peak and Off-peak times, Smart-charging slots and usage instead. The Agile design is in this folder's history.
- **How the Hub talks to Octopus and myenergi:** [ADR 0007](../../../docs/adr/0007-energy-from-octopus-rates-and-the-zappi.md).

## Where the data comes from

| What | From | Key needed | How fresh |
| --- | --- | --- | --- |
| Peak and Off-peak rates | Octopus GraphQL API: the account's current electricity agreement and its unit rates | Yes: account number and API key | Fixed for the term; checked daily so a renewal is picked up |
| When the Off-peak window is | The tariff's rules, written into the Hub: 23:30 to 05:30 | No | Fixed |
| Smart-charging slots | Octopus GraphQL API: `flexPlannedDispatches` for the car, `completedDispatches` for ones already past | Yes | Rescheduled through the day; checked every few minutes while the car is plugged in |
| Live demand, Car status | myenergi cloud API, the Zappi's status (`cgi-jstatus-Z`) | Yes: serial and API key | About a minute |
| House use and Car charging per minute | myenergi cloud API, the Zappi's day history (`cgi-jday-Z…`) | Yes | Minutes |

The myenergi API is unofficial: myenergi issues the key but publishes no documentation, so the endpoints come from community work and could change without notice. A test against the Household's real account on 31 October 2026 confirmed that the zappi GLO works with it, through a virtual hub on server `s18`:

- **Status** gives grid demand in watts (`grd`), whether the car is plugged in (`pst`), the charging state (`sta`) and energy this session (`che`, kWh).
- **Day history** gives one row per minute, with grid import (`imp`) and energy delivered to the car (`h1d`) in joules. There's no solar, so `exp` and `gen` are absent. House use is `imp − h1d`.
- **A normal day returned 1,441 rows**, one more than there are minutes. Adding up must not count a minute twice, and must cope with clock-change days (23 or 25 hours).

A test against the Household's Octopus account on 31 October 2026 found:

- **The rates come only from GraphQL.** Octopus's REST products list doesn't include the tariff, and its unit-rates endpoint returns nothing for it. The account's agreement returns the two rates, but not the times they apply.
- **Octopus controls the car through Škoda, not the Zappi.** The account's smart device is the car itself, so slots show up only in Octopus.
- **Past slots are listed too.** `completedDispatches` gives each slot's start and end, including Half-hours just outside the Off-peak window, so a Half-hour can be costed after its slot has gone.

## How it works at the wall

- **Price now:** Peak or Off-peak and the rate, such as "27.4p · Peak".
- **Next cheap:** the next Smart-charging slot if one comes before 23:30, otherwise the Off-peak window, with its rate. During a cheap time, when it ends.
- **Using now:** Live demand, refreshed about every minute, with the Car's state when it's plugged in.
- **Today:** a bar for each Half-hour so far, House use and Car charging stacked, over a strip showing which Half-hours were Peak, Off-peak or a Smart-charging slot, and today's cost so far.
- **This bill:** the account's billing period so far, from its start ("Day 4 · from 17 Dec"): the total with VAT, and House, Car and Standing charge, each in kWh or days and £, adding up to it. Octopus's costed daily readings give the days it has reported, and the Zappi the days it hasn't yet. Underneath: "Heading for £X by <date>", projected over the last statement's length, and the last bill: the total of the latest statement's electricity charges, with VAT (AB#175). Without any electricity charge on that statement, or for a catch-up over more than a period and a week, the line is just "Heading for £X by <date>".
- **Yesterday:** House use and Car charging in kWh and £, and how much of the House use was Off-peak.

## The Today view card (board C)

Above the Shopping list: Live demand, today's cost so far, and a car icon: grey when it's unplugged, amber when it's plugged in, and amber with a pulsing bolt while it charges. A Smart-charging slot gets a line when one is on or next; the Off-peak window doesn't, as it never moves. Tapping the card opens the Energy Section. The Shopping list shows 3 items and "+N more" to make room.

Built differently from board C, which showed the price now and the next cheap time (31 October 2026): with two fixed rates and a fixed window, those say the same thing every day, while usage, cost and the car change.

## The car, from Škoda (AB#219, AB#221)

Škoda launched an official API for owners in 2026, which [ADR 0007](../../../docs/adr/0007-energy-from-octopus-rates-and-the-zappi.md) predates. One request, `GET /api/v1/vehicles/{vin}` with an API key made in the MyŠkoda app, returns everything the car reports. Checked against the Household's car on 30 December 2026:

- **Range and battery:** `charging.status.battery.remainingCruisingRangeInMeters` and `stateOfChargeInPercent`. The range is in metres: 206,000 matched the 128 miles MyŠkoda showed.
- **Charging:** state, power, time to full, the charge limit and the plug. **Climate:** state, target temperature and window heating. **Odometer**, in km. **Lock state:** doors, windows, boot, bonnet and lights.
- **Where it's parked:** latitude, longitude and a street address, only while `PARKED`. While it's moving the state is `IN_MOTION`, with no position.
- **A picture of the car** (`renderUrl`): a side view on a transparent background, served without the key and cacheable for 30 days. Škoda's, so it isn't put in this public repo.
- **Limits:** 50 requests an hour (the documentation says 20 and may change), and the key expires after about six months.
- **What it can't do:** lock or unlock, or heat the seats or steering wheel. It can start the air conditioning, which [AB#220](https://rossgraham.visualstudio.com/FamilyHub/_workitems/edit/220) is for.

Decided (30 December 2026): the range shows beside the battery on the Today view's Energy card and in Using now, plugged in or not; that battery and range both come from Škoda's reading, with Octopus keeping the charge line and limit on the chart; the key on the Pi is acceptable though it can also control charging and climate; and the Hub warns on the Energy card from 14 days before the key expires. Built in AB#221. Mockup: [`car-range.html`](car-range.html).

The Car page, decided the same day, is [`car-page.html`](car-page.html), in three stories:

- **The page (AB#219), board A:** the car's picture, range, battery, charging, climate and mileage, and what's locked or open. It has its own tab, after Energy, and tapping the car on the Today view's Energy card opens it too. Eleven tabs fit beside the longest message at 116 px each, down from 128.
- **The map and address (AB#222), boards B and B2:** a pin on OpenStreetMap's map, with only the street and town. Decided 31 December 2026: at home it says "At home", with a house in place of the map; the Hub learns where home is from the car and the Zappi both being plugged in; and the lock card gets smaller, listing only what's open, on or not known. Until it's built the Hub doesn't ask Škoda where the car is.
- **Pre-heating (AB#220), board D:** on the Climate tile, always to 21°. Anyone at the wall can start it by holding the button for a second, and stop it with a tap. Not plugged in, it runs off the car's battery from 20% up; under that there's no button.

## Settings

- **The Octopus account number and API key**, and **the Zappi's serial and myenergi API key**, are secrets, in Azure Key Vault like the others, and in `app/.env` on the PC. So are **the car's Škoda API key and VIN**.
- **The rates aren't settings.** They come from the account's current agreement, so a renewal at new prices needs no change. The Off-peak window is part of the tariff, written into the Hub.

## Still open

1. **Smart-charging slots in the bill:** Octopus says the whole house pays the Off-peak rate during a slot, but owners report exceptions, such as charging beyond six hours a day. Today and Yesterday cost slots at the Off-peak rate. This bill uses Octopus's own costs for the days it has reported, so it prices slots however Octopus does.

Answered:

- **Whether the rates include VAT** (19 December 2026): they don't. The account's rates, standing charge and costed readings are all before VAT, and a statement adds exactly 5%. Today, Yesterday and the Price now tile show them as Octopus reports them, before VAT; This bill adds 5% (ADR 0007). Whether the whole page should include VAT could be a separate idea.
