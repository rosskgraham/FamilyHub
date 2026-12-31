# FamilyHub

A family wall display in the kitchen that shows the household's calendars, a shared shopping list, and quick controls, at a glance and by touch.

## Language

### People

**Household**:
The family the Hub serves, set up in Settings and kept in the Hub's database. Sample data uses a made-up Household: Ross, Sam, Maya and Leo.
_Avoid_: Users, accounts, family group

**Member**:
One person in the Household. Every Event and lane belongs to a Member or to Everyone.
_Avoid_: User, person, profile

**Everyone**:
The owner of Events on the Family calendar, which belong to the whole Household rather than one Member, such as bin day.
_Avoid_: All, family, shared

**Household account**:
The account a Member signs in to the Family app and the Backend with: their own Google account, through Microsoft Entra External ID. Only the accounts on the Backend's list get in, each linked to one Member ([ADR 0014](docs/adr/0014-household-accounts-in-cosmos-db.md)). The Hub signs in as itself, and has none.
_Avoid_: User, login, profile

**Phone session**:
A phone's sign-in to the Backend, which it gets when a Member signs in once in the Family app. It lasts while the phone is used, and ends after 90 days unused, at Sign out, or when it's ended for a lost phone ([ADR 0016](docs/adr/0016-sign-in-held-by-the-backend.md)). Not a Routine.
_Avoid_: Login, token

### The device

**Hub**:
The wall-mounted touchscreen in the kitchen, and the product as a whole.
_Avoid_: Screen, display, dashboard, tablet

**Family app**:
The Household's own app on their phones, installed from Chrome rather than an app store, where each Member signs in as themselves to use the Shopping list and the To-dos, and to add Photos. In use for the Shopping list and To-dos, which are the Backend's, as the Hub's are, and for adding Photos, shared to it from the phone's photo app or picked with Add photos ([ADR 0010](docs/adr/0010-shared-lists-in-an-azure-backend-with-an-installable-family-app.md)).
_Avoid_: Phone app, mobile app, PWA

**Backend**:
The Hub's own service in Azure that holds the Shopping list, the To-dos, the meals and the photos for the Family app and the Hub ([ADR 0010](docs/adr/0010-shared-lists-in-an-azure-backend-with-an-installable-family-app.md)).
_Avoid_: Server (the Hub's server on the Pi), cloud, API

**Section**:
One of the Hub's top-level areas, each for one job: Calendar, Shopping, Chores, Watch, Energy or To-dos.
_Avoid_: App, tab, page, mode, screen

**Today view**:
The Hub's home view: what's next, the rest of today, the next few days, and the Shopping list. It sits outside the Sections, and the Hub returns here when left alone, unless something is playing in Watch.
_Avoid_: Home screen, main view, dashboard

**Day view**:
The Calendar section's view of every Event on one day, opened from a day's heading or "+N more" on the Today and Week views. Its arrows step a day at a time.
_Avoid_: Agenda, daily view

**Week view**:
The Calendar section's view of the next 7 days of all Members' Events, one column per day, starting with today. Its arrows step a week at a time.
_Avoid_: Calendar view, week columns

**Sleep**:
The Hub's overnight state: a dim clock and the next Event, during the Sleep hours chosen in Settings (22:00 to 06:30 unless changed). A touch wakes it for two minutes.
_Avoid_: Standby, screensaver, off, night mode

**Lights out**:
Part of Sleep when the screen is dark, with its backlight off, during hours chosen in Settings (00:00 to 06:00 unless changed). A touch lights the screen and wakes the Hub for two minutes. It can be turned off, and always falls inside Sleep.
_Avoid_: Screen off, blank, standby, display sleep

**Day theme / Evening theme**:
The light look the Hub uses until sunset, and the dark look it uses after.
_Avoid_: Light mode, dark mode, night mode

**Theme choice**:
Chosen in Settings: Auto (the Day theme until sunset, the Evening theme after), Light (always the Day theme) or Dark (always the Evening theme). Sleep is dark whatever is chosen.
_Avoid_: Mode

**Needs attention**:
What needs Ross as the one who looks after the Hub: a source failing for an hour, the internet, repeated Internet drops, Google or the backup needing signing in again, no backup for 2 days, or the Pi too warm. A count on the Settings cog shows how many, red if any needs doing and amber if they only need watching, and Settings lists them first. Items go away by themselves once fixed. Not the family's "Offline" in the bottom bar.
_Avoid_: Alerts, notifications, warnings, errors

**Internet drop**:
A few seconds without the internet, seen from the Hub's own fetches: 3 or more sources timing out or failing on the network within 15 seconds, counted once however many it hits. Two within an hour of each other show in Needs attention, until an hour goes by without one.
_Avoid_: Outage (an hour or more, which is "Can't reach the internet"), blip

**Heating**:
The house's central heating, as the Nest thermostat reports it: the inside temperature and humidity, and whether it's heating, set to a target, in Eco or off. Shown in the header beside the weather ([ADR 0013](docs/adr/0013-the-nest-through-googles-sdm-api.md)).
_Avoid_: Climate, thermostat (the device itself), boiler

**Target**:
The temperature the Heating is set to heat to. Changed at the Nest's dial, in its app, by its schedule, or from the Hub's Heating panel, opened by tapping the Heating in the header: − and + in 0.5° steps between 16° and 22°, only in Heat. A change lasts until the schedule's next one.
_Avoid_: Setpoint (the API's word), boost

**Timer**:
A kitchen countdown started at the Hub from the Timer button in the header: a preset or 1 minute to 12 hours (set in hours and minutes), with an optional name, up to 4 at once. Kept by the Hub's server in its database, so a reload doesn't lose it; the page works out what's left from its end time. The soonest shows in the header, and a finished one rings until it's stopped (see Ringing). The Kitchen Echo's own timers aren't shown.
_Avoid_: Alarm (a time of day, see Alarm), stopwatch

**Alarm**:
A reminder at a time of day, set from the Alarms tab of the Timers panel: the time in 5-minute steps, the days of the week it repeats on (none chosen means once, the next time it comes round) and an optional name. Kept by the Hub's server in its database; times are UK wall-clock times, so 08:15 rings at 08:15 either side of a clock change. A switch turns it off without losing it, and a once Alarm switches itself off after it rings. It rings like a finished Timer (see Ringing), with +5 min and Stop. Not a wake-up alarm.
_Avoid_: Wake-up alarm, reminder (a To-do's word)

**Quick action**:
A one- or two-tap change made at the Hub: switching view or Section, or adding, ticking off or removing a Shopping item. Creating or editing Events is not a Quick action; that happens on phones.
_Avoid_: Shortcut, command

### Calendar

**Calendar**:
An existing Google calendar that the Hub reads Events from: a Member calendar or the Family calendar. The Calendar is the master copy; the Hub never holds the only copy of an Event.
_Avoid_: Feed, source, account

**Member calendar**:
The Calendar belonging to one Member. By house rule, an Event for only one Member goes on that Member's calendar.
_Avoid_: Personal calendar, my calendar

**Family calendar**:
The one Calendar for Events that involve the whole Household.
_Avoid_: Shared calendar, combined calendar, household calendar

**Event**:
Something happening at a time or on a day, as recorded in a Calendar.
_Avoid_: Appointment, entry, booking

**Multi-day event**:
An Event that spans more than one day, such as half term or a work trip. It's shown as one span across its days, not repeated on each.
_Avoid_: Long event, recurring event

### Shopping

**Shopping list**:
The Household's one shared list of things to buy.
_Avoid_: Grocery list, list, basket

**Shopping item**:
One thing on the Shopping list, either still to get or ticked off.
_Avoid_: Entry, product, line

**Tick off**:
Mark a Shopping item as got, at the Hub or on a phone. It stays on the list, struck through, for 10 minutes, so a mis-tap can be undone, then drops off.
_Avoid_: Complete, check, done

**Remove**:
Take a Shopping item off the list straight away, for one added by mistake.
_Avoid_: Delete, clear

**Shop**:
A shop the Household buys from, such as Aldi or Lidl, that the Shopping list can be sorted for in the Family app. Each Shop learns its own walking order from the Shopping items dragged into place while it's picked. Shops are shared by the Household; which one is picked is up to each phone.
_Avoid_: Store, supermarket

**Walking order**:
The order a Shop's aisles bring Shopping items up in, as the Shop has learned it, by item name, so it carries over from one trip to the next.
_Avoid_: Sort order, aisle order, layout

**Quick Add**:
The panel at the wall's Shopping list, opened by its Quick Add button beside Add item, that offers things to add in a few taps: first the ingredients of the Plan's Meals not already on the list, under For planned meals, then the Regulars. Tick what's needed and add them in one go.
_Avoid_: Regulars panel

**Regulars**:
The Shopping items the Household buys most often and most recently, offered to add in a few taps instead of typed. Worked out from the last 12 weeks of what was ticked off, leaving out what's already on the list. Anyone can mark one Don't suggest, which holds until that item is added again. At the wall, the Quick Add panel offers the ingredients of the Plan's Meals first, under For planned meals; there, and for the Regulars, an item ticked off in the last 10 minutes counts as on the list too, so something just bought isn't offered again.
_Avoid_: Favourites, recent items, staples, usuals

**On the list**:
A name that matches a Shopping item still to get, ignoring case, spacing and trailing punctuation as the backend does. Adds still waiting to be sent count; items ticked off don't, as they've been bought. An ingredient on the list can't be ticked to add again.
_Avoid_: Already added, duplicate, in the basket

### Meals

**Meal**:
A dinner the Household saves to plan again, with a name and its ingredients in order. A one-off, such as a takeaway, is a Meal with no ingredients.
_Avoid_: Recipe, dish

**Plan**:
Which Meal is for dinner on each day, one per day, for today and the next 6 days. Planning a day again replaces its Meal.
_Avoid_: Menu, schedule, rota

### Photos

**Photo**:
A picture a Member shares to FamilyHub from their phone, kept as a JPEG copy 1920 px on its long side, made on the phone with no EXIF, so no GPS (AB#144), and shown on the wall when someone asks. Anyone can delete one, and it can be restored for 30 days, after which it's gone for good ([ADR 0019](docs/adr/0019-photos-in-a-blob-storage-account-of-their-own.md)).
_Avoid_: Picture, image, album

**Photos tab**:
The wall's tab after Ideas, the only way to see the Photos there: every Photo, newest taken first, and one opened full size with when it was taken and who added it (AB#146). There is no Photos card on the Today view.
_Avoid_: Gallery, album

**Slideshow**:
The Photos played on the whole wall, shuffled, about 10 seconds each, each shown once before any repeats. It only starts from a tap on Slideshow, stays on past the two-minute return to Today, and ends when it's closed or Sleep starts (AB#146).
_Avoid_: Screensaver, photo frame

### Ideas

**Idea**:
Something a Member asks for from the wall, or a bug they report there, which the backend puts on the private board as a card in New, tagged `from-kids`, saying who sent it. Who sent it never goes in the repo. The Ideas tab shows where each is in kid words, from the board column: Dad's thinking about it (New), Planned (Refined), Being built (Develop), Nearly there (Develop Done, Test and Test Pass), It's on the Hub! (Done) and Not this time (Removed). One the backend hasn't taken yet is Not sent yet.
_Avoid_: Request, suggestion, ticket

**Me too**:
A Member backing someone else's Idea, once each, while it's in New or Refined on the board. The Hub keeps who's backing which, and the list puts the open ideas first, each the most backed first. The count shows on the board card as one `me too: N` tag.
_Avoid_: Like, +1 (the API calls the count votes)

### To-dos

**To-do**:
A job for the Household that isn't a Chore, such as entering the meter readings, in the Backend, shared by the Hub and the Family app (until AB#121 the Hub's came from a Google Tasks list). It may have a due date, and happens once or repeats, has no owner, earns no Stars, and is ticked off or removed like a Shopping item. A repeating one, by one of the presets (every day, every week on chosen days, every 2 weeks, every month on a date or a weekday, every year), shows once, at its current occurrence; ticking it off counts that occurrence done and moves it to the next date from today. Removing one, or a long press on it at the Hub, offers Skip this one, which moves it on without counting it done, or Stop repeating, which removes it. Its text, date and repeat can be edited on a phone or at the Hub.
_Avoid_: Task (a Google Tasks item), chore, job

### Chores

**Chore**:
A job a child is expected to do, such as making their bed, ticked off at the Hub. A Chore can be in more than one Routine, such as brushing teeth morning and evening, and each is ticked off separately.
_Avoid_: Task (a Google Tasks item), To-do (anyone's, not a child's), job

**Routine**:
A named group of Chores done at one time of day, such as Morning or Evening. The one whose time it is shows as "Now".
_Avoid_: Schedule, list, session

**Star**:
What a child earns for ticking off a Chore or doing a Bonus job, 1 to 3 each. Each child's Stars add up over time, separately.
_Avoid_: Points, score

**Bonus job**:
An extra job, shown as Up for grabs, that any child can do for Stars. It can be done once a day, by one child or by several together, and each child who did it gets its Stars.
_Avoid_: Extra chore, task

### Games

**Word of the day**:
The Games Section's daily word game: a five-letter word, the same for every Member, with six Goes to find it. Each Member plays their own game, and a new word comes at midnight.
_Avoid_: Wordle (another game's name), puzzle

**Go**:
One guess at Word of the day. Each letter is marked as in the right place, in the word somewhere else, or not in the word. A guess that isn't a word the Hub knows doesn't use up a Go.
_Avoid_: Guess, try (that's Stop the clock), turn

**Number of the day**:
The Games Section's daily numbers game: six numbers and a Target, the same for every Member, and + − × ÷ to reach it. Each Member plays their own game, and new numbers come at midnight.
_Avoid_: Countdown (another game's name)

**Target**:
The three-digit number to reach in Number of the day, from 101 to 999. It can always be reached exactly.
_Avoid_: Goal, answer, Target time (that's Stop the clock)

**Step**:
Two numbers joined with + − × or ÷ into one new number in Number of the day. A Step is allowed only if its answer is a positive whole number, and each number can be used once.
_Avoid_: Go (that's Word of the day), move, sum

**Stop the clock**:
The Games Section's daily game of skill: a clock that hides after 2 seconds, to stop as close to the day's Target time as possible. Each Member has three Tries, and their closest counts. A new Target time comes at midnight.
_Avoid_: Timer (that's a kitchen timer), stopwatch

**Target time**:
The time to stop at in Stop the clock: a whole second from 5 to 10, the same for every Member, and never the same two days running.
_Avoid_: Target (that's Number of the day), goal

**Try**:
One run of the clock in Stop the clock, measured to the hundredth of a second. One never stopped ends 5 seconds after the Target time and is used up. One interrupted by a timer or alarm ringing, or by leaving the page, isn't used up.
_Avoid_: Go (that's Word of the day), attempt, turn

**Snake**:
The Games Section's game of skill for one: a snake steered by swiping, which eats fruit to grow, and goes off one side of the board and back on the other. Only running into itself ends the game. A Member can play as often as they like, and their score, the fruit eaten in one game, counts however the game ends. Only their best each day is kept.
_Avoid_: Go, Try (those are other games')

**Family Wars**:
The Games Section's game for two people together: a food fight, taking turns to choose a food (custard pie, sprout, jelly, watermelon or pizza frisbee) and throw it across a cake landscape, with wind. Two Members play, or a Member and a Guest, with three Hearts each, and the last one standing wins. It's just for fun: nothing is saved, so it's never a Win, a streak or "played today".
_Avoid_: Worms (another game's name)

**Heart**:
One of a player's three lives in Family Wars, lost to a food that hits them or, for all but the sprout, lands close by. Every hit takes one, whatever the food. A throw never costs the thrower one.
_Avoid_: Life, health, Star (that's Chores)

**Win**:
Solving Word of the day, finishing Number of the day exactly on its Target, being the day's closest at Stop the clock, or having the day's best score at Snake. A tie at Stop the clock or Snake gives each of them a Win, and those two count only once the day is over. A game finished any other way keeps a streak going but isn't a Win.
_Avoid_: Point, score, Star (that's Chores)

**Leaderboard**:
The Games front page's table of each Member's Wins this week, Monday to Sunday in the Household's time, with last week's winner underneath. Today's Wins at Stop the clock and Snake join it at midnight. Every Member is listed, and Members with the same Wins share a place.

**Guest**:
A visitor at the wall who plays a practice game of Word of the day, Number of the day or Stop the clock, from a Guest card on its Who's playing page, or who plays Snake, or is one of the two players in Family Wars. A Guest has no name, and in the daily games gets a puzzle or Target time from a random earlier day, never today's. Nothing a Guest does is kept, so it never touches a streak, the Leaderboard or "played today".
_Avoid_: Visitor, anonymous player
_Avoid_: League table, rankings

### Running

**Athlete**:
Someone whose results the Running section keeps: a name, and the Member's account if they have one. Athletes belong to Running, not to the Household's Members, as a younger athlete may have no account. Anyone in the Household can see and add results for any athlete.
_Avoid_: Runner, player, user

**Result**:
One athlete's mark at one event on one day, with an optional meeting and age group. Every result is kept; the Personal best is worked out from them.
_Avoid_: Time (a result at a jump is a distance), score, record

**Mark**:
What a result is: a time in seconds or a distance in metres, typed as it is written on the results (4:39.80, 18:52, 12.51, 1.61).
_Avoid_: Score, time (unless it is one)

**Personal best (PB)**:
An athlete's best mark at an event: the lowest time or the highest distance. Never stored, always worked out from the results. A PB set in the last 14 days shows green, with **New PB**.
_Avoid_: Record, best

### Energy

**Peak rate / Off-peak rate**:
The two prices per kWh on the Household's Intelligent Octopus Go tariff. They're fixed for the tariff's term: the Off-peak rate in the Off-peak window and Smart-charging slots, the Peak rate at all other times.
_Avoid_: Day rate, night rate, unit rate, tariff (the whole product)

**Off-peak window**:
23:30 to 05:30 every night, when the whole house pays the Off-peak rate.
_Avoid_: Night, cheap hours, economy

**Billing period**:
The days one Octopus bill covers. The Household's billing is flexible, so the current period has a start but no end until the bill is issued. This bill on the Energy Section adds up the current one so far.
_Avoid_: Billing cycle, month

**Smart-charging slot**:
A time Octopus schedules the car to charge, through Škoda's connection to the car, sometimes outside the Off-peak window. While it lasts, the whole house pays the Off-peak rate.
_Avoid_: Dispatch (Octopus's word), boost, bonus slot

**Range**:
How far the car can go on the battery it has, in whole miles, as Škoda works it out. It shows beside the battery, and both come from the same reading, so they always agree.
_Avoid_: Mileage (how far the car has been driven), distance

**Car page**:
The Hub's page about the car, opened from the Car tab after Energy or by tapping the car on the Today view's Energy card: its Range, battery, charging, climate, Mileage, where it's parked, and what's locked or open, from Škoda's last reading. Its only command is Pre-heating.
_Avoid_: Car section, car dashboard

**At home** (the car):
Within 150 m of where the car last charged on the Zappi, or while Škoda and the Zappi both say it's plugged in. The Hub learns the place by itself, and the Car page then shows no map or address. Until the first charge at home, the car is shown on the map wherever it is.
_Avoid_: Garage, base

**Pre-heating**:
Starting the car's air conditioning from the Car page's Climate tile, always to 21°, so the cabin is warm before going out. Held for a second to start, one tap to stop. On a warm day the car may cool to 21° instead.
_Avoid_: Preconditioning, remote start, climate control

**Mileage**:
How far the car has been driven in all, in whole miles, from its odometer.
_Avoid_: Range (how far it can still go), odometer

**Lease allowance**:
The miles the car's lease allows in all: its miles a year times its years, such as 60,000 for 4 years at 15,000. The Mileage tile compares the Mileage with an even pace through it, "under pace" or "over pace", and says where it's heading by the lease's end at the last 60 days' rate. The lease's dates are settings, never in the repo.
_Avoid_: Mileage limit, excess

**Half-hour**:
One of the periods each day is measured and costed in, starting on the hour or half past: 48 a day, or 46 and 50 when the clocks change.
_Avoid_: Slot, period, interval

**Live demand**:
The power the house is drawing from the grid right now, measured by the Zappi's grid clamp.
_Avoid_: Usage now, load, consumption

**Car charging**:
Electricity the Zappi delivered to the car.
_Avoid_: EV usage, charger load

**House use**:
Electricity the house drew from the grid, less Car charging.
_Avoid_: Home usage, consumption, base load

**Ringing**:
A finished Timer, or an Alarm whose time has come, taking over the whole screen, above every view, panel, the keyboard and Sleep (in Sleep's dim colours), with Stop and +1 min (+5 min for an Alarm). The ring sound repeats every few seconds for 2 minutes, then it stays on screen silently until Stop, clearing itself after 30 minutes. In Lights out the screen lights from a minute before a Timer or an Alarm rings, and stays lit while it rings.
