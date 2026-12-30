# The Hub may pre-heat the car: start and stop its air conditioning, and nothing else

ADR 0007 says the Hub only reads the car. AB#220 lets anyone at the wall warm the car before going out, from the Car page's Climate tile, so the Hub now sends the car two commands through Škoda's official MyŠkoda Public API, with the same key it reads with. Nothing else changes: it still never starts or stops charging, never asks where the car is, and the API can't lock or unlock it.

- **Only two commands.** `POST /api/v1/vehicles/{vin}/air-conditioning/start`, with `targetTemperature` `{"value": 21, "unit": "CELSIUS"}` and `airConditioningWithoutExternalPower: true`, and `POST .../air-conditioning/stop`. The car lists both, and neither needs the S-PIN. The Škoda client (`app/src/lib/server/energy/skoda.ts`) has a method for each and no other way to send a request, and a test checks it.
- **Always 21°, and off the battery from 20% up.** Not plugged in and under 20%, there's no button, and the server refuses a start too. If the plug or the battery isn't known, there's no button either. Plugged in, any level will do. Ross decided this on 30 December 2026.
- **Asked for by a person, once.** A start is held for a second, as "Hold to change" is in Settings, so a tap in passing sends nothing; Stop is one tap. Each command is sent once and never again by the Hub itself, whether Škoda refuses it, answers 429 or 5xx, or doesn't answer. Commands go one at a time: a second waits for the first to be answered, and the same one while the Hub waits for the car isn't sent again.
- **Škoda's 202 only means it's been asked.** The Hub then reads the car every 30 seconds until it reports the change, for up to 5 minutes, then goes back to every 15 minutes. Those quick reads are at most 10 of the 50 requests an hour Škoda allows, however many commands there are. If the car hasn't reported it after 5 minutes, the tile says "Didn't start", with "Hold to try again", for 15 minutes or until someone tries again.
- **What it shows comes from the car.** "Asking the car…" until the car reports it, then "Heating to 21°" and "Ready about 08:30", from `estimatedReachOfTargetTemperatureAt`. On a warm day the car may cool to 21° instead, and the tile says so. Whatever the car reports, including heating started from MyŠkoda, is what the tile shows.
- **Sample data sends nothing.** It plays out on the screen, in the browser, and the Hub's server has no car to send a command to.
- **Logged without secrets.** Each command, its failure and the car's report are one line each in the journal, without the key or the VIN, which never reach the screen either.

The key was already able to do this (ADR 0007 accepted that), so nothing new is placed on the Pi.

## Considered Options

- **Keep reading only:** warming the car means finding a phone and opening MyŠkoda, which is what Ross asked the Hub to replace.
- **Heating at a set time, a chosen temperature, seat or window heating:** not asked for, and the API can't heat the seats or steering wheel. Each would be its own decision.
- **Trying a failed command again automatically:** the car could start heating long after the person asking had given up and gone, running the battery down. A person asks again instead.
- **Reading the car every 30 seconds whenever the page is open:** it would use up Škoda's 50 requests an hour for a change that only happens after a command.
