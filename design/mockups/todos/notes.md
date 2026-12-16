# To-dos: design notes

A design for a To-dos Section and a Today view card, with the Shopping list on the Today view slimmed to a card. Built on 7 November 2026; the screenshot tests show it (`app/e2e/__screenshots__/todos.png` and `today.png`). Boards F, G and H (`Section.dc.html`, `Press.dc.html`, `Edit.dc.html`, approved 27 November 2026) add repeats, for AB#121, and editing at the Hub, for AB#122; `todos-repeat-press.png` shows board G as built, and `todos-edit.png` and `todos-add-keyboard.png` board H.

## Now: To-dos are the backend's (AB#121, 30 November 2026)

The Hub's To-dos moved from Google Tasks to the family app's backend, so the wall and the phones show one list ([ADR 0010](../../../docs/adr/0010-shared-lists-in-an-azure-backend-with-an-installable-family-app.md), [the family app notes](../../family-app/notes.md)). What changed from the Google Tasks design below:

- **Repeats show ahead of time.** A repeating To-do shows once, at its current date, with the repeat icon and its repeat in words under its text in the Section ("Every month on the first Monday", board F). The Today card leaves the repeat line out, to keep its rows.
- **Ticking one off** shows that occurrence done in its place for 10 minutes, then the To-do at its next date. A tap in those 10 minutes unticks it.
- **A long press on a repeating To-do** opens Edit, Skip this one, with the date it moves to, Stop repeating, and Keep (board G). On a one-off it opens Edit, Remove or Keep, in the same dialog. In a To-do's 10 minutes done there's no Edit.
- **+ Add to-do and Edit** open one panel (board H, AB#122, 30 November 2026): the text with the on-screen keyboard, Date (No date, Today, Tomorrow and the Hub's own month calendar, not the browser's date picker, which is small by touch; any date, as on the phone) and Repeat (the family app's presets, worded from the date). It works as the family app's sheet does. The keyboard lifts only the text box's own form, if anything, so the panel's title and Save stay on screen, and its Enter saves. As built, Save, the picked date and the picked repeat use the Hub's ink rather than the mockup's blue, as the Hub's other panels and board G do.
- **Every N days, weeks or months** (AB#171, board I, 16 December 2026): one more row below the presets, "Every …". Picked, it shows a number with − and +, days, weeks or months, and quick picks (28, 30, 56, 60, 90 days, 3 months). It counts from the due date, as every repeat does, so a late tick goes to the next date in its series. Every N months only goes to the 28th, as every 2 months from the 31st would skip to August; on a later date months aren't offered, and moving the date past the 28th stops it repeating. As built, it uses the Hub's ink rather than the mockup's blue.
- **No list to choose in Settings**, and the Hub's Google sign-in no longer asks for Google Tasks. The Google Tasks list was left as it was; nothing was imported, as it held only test To-dos.

The rest of this page is the design as it was built on Google Tasks, kept for its history.

## The idea

The Household's jobs that aren't Chores, such as entering the meter readings or booking the car's MOT, live in a Google Tasks list called "Family Task List". Some happen once, some repeat. The Hub shows what's due today and what's overdue, and the To-dos with no date, and anyone can tick a To-do off at the Hub, or on a phone in the Google Tasks app.

To-dos aren't Chores. Chores are the children's, grouped into Routines, and earn Stars. To-dos are anyone's, and earn nothing.

## Decided

- **Google Tasks drives To-dos** (7 November 2026). The list lives in the Household's Google account, like the Shopping list ([ADR 0003](../../../docs/adr/0003-shopping-list-in-google-tasks.md)), so phones can add and edit To-dos today, with nothing new to install. The Hub never stores To-dos itself.
- **Repeats are set up on phones**, with all the Google Tasks app's options: every 2 weeks, the first Monday of the month, a set date and so on. The Hub doesn't know a To-do repeats, and doesn't need to.
- **No "after it was last done" repeats.** Google Tasks doesn't offer them, and none are needed.
- **To-dos are unassigned.** It's one shared list with no owner, so To-dos show without a Member's colour or initial.
- **At the Hub, only one-off To-dos can be added**, with the on-screen keyboard, like Shopping items. Repeating ones are made on a phone, because the API can't create them.
- **Tick off works as it does for Shopping:** struck through for 10 minutes so a mis-tap can be undone, then gone.
- **Remove works as it does for Shopping too** (8 November 2026): a long press offers **Remove** or **Keep**. For a repeating To-do, removing skips that one occurrence, and the repeat carries on.
- **A To-dos Section, and a card on the Today view.**
- **The Today view's Shopping list becomes a card** with the count ("6 to get"), a quick **+ Add** button, and a tap through to the Shopping Section. The full list only ever showed its first few items there anyway, and the space goes to To-dos.
- **The Shopping card is dropped from the Today view** (17 November 2026). "6 to get" says nothing at a glance, and adding happens in the Shopping Section anyway. The To-dos card takes its space, showing five rows instead of three.

## What the Google Tasks API does with repeating tasks

A test against "Family Task List" on 7 November 2026, with a task repeating daily at 9:00 ("Rpt1"), a one-off task today at 9:00 ("Norpt"), and a second daily repeat ("Rpt2"):

- **A repeating task looks just like a one-off.** The API returns no repeat rule.
- **Times are dropped.** Due dates come back as the date at midnight UTC (`2026-11-07T00:00:00.000Z`), without the 9:00. The Hub can say "due today", never "due at 9:00".
- **Ticking off through the API is safe.** "Rpt1", ticked off by the Hub's API call, was marked `completed` with the same ID and due date. The phone still showed it repeating, with "Next: Tomorrow".
- **Ticking off on a phone looks the same**, plus `"hidden": true`, which is how the app moves it into its Completed section. The Hub must treat any `completed` task as done, hidden or not.
- **`completedMin` leaves out every task that isn't ticked off.** Asking for tasks completed in the last hour returned only the two ticked-off ones, so the Hub reads the whole list and drops old ticked-off To-dos itself.
- **The next occurrence isn't listed yet.** After either kind of tick-off, the API showed no "Rpt1" or "Rpt2" for tomorrow.
- **Each occurrence is a new task with a new ID** (checked 8 November 2026). Just after midnight UTC on its due day, Google created the next occurrence of each daily repeat as a new task, due that day. The ticked-off occurrences from the day before weren't listed any more, even with completed and hidden tasks included. So "ticked off today" and "due again" are always different tasks, and ticking off at the Hub only ever affects one occurrence.
- **Deleting skips one occurrence** (tested 8 November 2026). Deleting today's "Repeat Daily 10am" through the API answered 204, and Google listed tomorrow's straight away as a new task. The phone still showed it repeating, "Tomorrow at 10". Unlike ticking off, deleting lists the next occurrence at once.

So the Hub can show what's due and overdue, and one-off To-dos with future dates. It can't show a repeating To-do ahead of time.

## How it works at the wall

- **The side column of the Today view:** the Energy card, then To-dos (the Shopping card was dropped on 17 November 2026).
- **Which list holds To-dos** is chosen on the setup page, like the Shopping list.

- **Today view card:** To-dos due today or overdue, overdue first, each with how late it is ("2 days late"), then To-dos with no date, which are free for anyone to pick up (added 20 November 2026). The "N due" count leaves the undated ones out. Ticking off works on the card itself.
- **To-dos Section:** overdue, today, and then what's coming, by date. One-off To-dos with a future date show there; repeating ones only once Google lists them. **+ Add** for a one-off To-do, with an optional due date.

## Open questions (on Google Tasks)

- **To-dos without a due date** show only in the Section for now. Should they be on the Today view card too?
