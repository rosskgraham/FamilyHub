# Games: design notes

A design with the main choices made. No code yet. Mockups: [`canvas.json`](canvas.json) and the `.dc.html` files here, published at https://claude.ai/artifact/4GW8Jr17Wm9SyhrWWu6hnB.

## Decided (24 November 2026)

- **Everyone plays their own game** (boards A–C), not one family board (board D).
- **Streaks, but no Chores Stars.** Finishing a game, solved or not, keeps a Member's streak going, so a hard word never breaks it. A day with no finished game ends it. Games earn no Stars, so they never feel like a chore.
- **A new word at midnight**, the same as the Chores' daily reset. A day's word belongs to that date.
- **The word lists come from [SCOWL](http://wordlist.aspell.net/)** (Spell Checker Oriented Word Lists). See [Where the words come from](#where-the-words-come-from).
- **At the wall only**, not in the family app on phones.
- **The answer list is kept in plain text.** It's visible in the public repo, and that's fine.
- **Rude words stay in the allowed guesses.** They never show unless someone types one, and they're never answers.
- **Members are drawn in their real Household colours.** The mockups give Ross magenta and Sam brown, which aren't Hub colours. The build uses each Member's own colour, so in the sample Household Maya is green and Sam is orange, close to the "right place" and "in the word" tiles. That's accepted, and the mockups aren't redrawn: Members only appear as round badges and tinted cards, and results are square tiles with letters.
- **Results and streaks are kept in the Hub's SQLite database**, as Chores are ([ADR 0006](../../../docs/adr/0006-hub-owned-data-in-sqlite.md)).

## The idea

The children love Wordle. A Games Section gives the Hub games the family can play at the wall, starting with **Word of the day**: one five-letter word a day, six goes to find it. Each go colours its letters: the right letter in the right place, a letter that's in the word somewhere else, or a letter that isn't in the word.

It is our own game in the same genre, not a copy of Wordle. It has its own name and its own colours: green for the right place and orange for in the word.

- **Green for the right place** (AB#102, 27 November 2026). It was blue at first, and the mockups still show blue. Green means good almost everywhere, so it reads at a glance, especially for the children. It's a dark green with a white letter (Day `#167A3A`, Evening `#1C8540`), at least 4.5:1 in each theme.
- **Orange, not yellow, for in the word**, so it still isn't Wordle's green and yellow. The orange is light with a dark letter and the green dark with a white one, so they differ in lightness as well as hue (at least 2:1), and anyone red–green colourblind can still tell them apart, as well as by where the letter is.
- **The same green elsewhere**: the Games list's Word of the day tiles and Number of the day's highlights use it too.

## How it works at the wall

- **A new tab, Games**, in the bottom bar, after Energy. It lists the games, with one so far (board A).
- **Everyone gets the same word each day**, with a new word at midnight.
- **Who's playing (board A):** a card for each Member says whether they've played today, their result, and their streak once it's two days or more. A tap on your card starts your game, or carries on one you've already started.
- **Playing (board B):** big 104px tiles, and a big on-screen keyboard that colours the letters already tried. A key to the three colours sits above the keyboard for children still learning the game. **Stop for now** leaves the game to come back to.
- **Solved (board C):** "You got it!" with a burst of stars, the number of goes, the streak and how the rest of the family has done today. The word shows while the celebration is open, which is only for the player who just finished. It closes by itself, as the Chores celebration does, and the word is hidden again.
- **No spoilers.** The screen is in the kitchen, where everyone can see it. A finished game shows only its colours, and the celebration hides the word again when it closes.

## Where the words come from

Two lists, both kept in the app:

1. **Answers:** common five-letter words the children will know (PLANT, BEACH, TIGER), enough for a year or two. They start from SCOWL's most common words, and a grown-up reads through them once to take out anything unsuitable or obscure.
2. **Allowed guesses:** a much bigger list of five-letter words from SCOWL's larger sizes, used only to check that a guess is a real word.

Why SCOWL:

- It's open. Ross has read and accepted [its licence](https://github.com/en-wl/wordlist/blob/v2/Copyright) (24 November 2026). Its copyright notice is kept beside the lists.
- It ranks words by size, from common to rare, which gives both lists from one source.
- It has British spellings, which suits a UK Household.

SCOWL comes as a SQLite database. The Hub doesn't ship it, and never reads it when running. Instead:

- **A script in the repo derives the five-letter lists from it.** It leaves out capitalised words (names and places), words with apostrophes or accents, and abbreviations, and it keeps both British and American spellings.
- **Allowed guesses are fully generated:** every five-letter word up to one of SCOWL's larger sizes, so re-running the script recreates the file exactly.
- **Answers start as candidates** from SCOWL's most common sizes, and are then edited by hand. The script never overwrites the answer file. A re-run only reports new candidates, so the hand edits survive.
- **What's committed:** the two word files, the script and SCOWL's copyright notice, not the database.
- **What was used (AB#67):** SCOWL's v2 branch at commit 1e5b7d3 (24 June 2026), through its `scowl_v0` view. The script is `app/scripts/word-lists.mjs`, and the lists and the copyright notice are in `app/src/lib/server/games/words/`.
  - **Allowed guesses (7,051 words):** SCOWL sizes up to 70 (its large spellchecker dictionary), in every dialect, American and British. Size 80 and above adds mostly obscure words.
  - **Answer candidates (1,914 words):** SCOWL's smallest size, 35 (it has nothing smaller). Only a word's own form, so no plurals or tenses, in British spelling, not regional to anywhere but Britain (no Australian slang), and with no usage note such as vulgar, offensive or informal.
  - **Answers (1,461 words, about four years):** the candidates with obscure, adult and gloomy words taken out by hand, such as abhor, death and fetid.
  - Every list leaves out Roman numerals, programmers' slang, abbreviations, non-words and SCOWL's rarer spelling variants.

Not chosen: the New York Times' own Wordle lists. They're widely copied, but they're the NYT's work, and their answers are in American English.

**Today's word is worked out from the date:** the Hub steps through the answer list in a fixed, shuffled order. Everyone gets the same word, it works offline, and it needs no server or API.

## Two layouts

**A–C · Everyone plays their own game (chosen).** Each Member has their own board and their own result.
- Everyone gets to play, at whatever time suits them.
- Streaks and results are per person, kept kind: no league table.

**D · One family board, taking turns (not chosen).** One board for the day. Each go starts by tapping whose go it is, and that person's badge sits beside their guess.
- A game to play together, perhaps at the weekend or after dinner.
- Only six goes between everyone, so a keen child can use them all up before anyone else gets a turn.

## Proposed glossary terms

- **Game**: something to play in the Games Section.
- **Word of the day**: the daily five-letter word game. *Avoid: Wordle.*
- **Go**: one guess at the word.

## Still open

Nothing. The work is split into AB#67 (word lists), AB#68 (playing) and AB#69 (the celebration and streaks).

# Number of the day

The second game (Feature AB#89), designed on 26 November 2026. Boards E–H are on the same canvas.

## Decided (26 November 2026)

- **Our own game in the numbers-game genre**, with its own name and look, not a copy of Countdown. _Avoid:_ Countdown.
- **No clock.** Stop for now, and carry on later, as with Word of the day.
- **The same six numbers and target for everyone**, worked out from the date, with new numbers at midnight. The target is from 101 to 999, and can always be reached exactly (AB#90).
- **The same target for children too.** There's no easier level.
- **Finishing:** make the target, or choose Finish with… to settle on your closest. Either keeps the streak going. Cards show "Got it" or "N away", never the working.
- **One way to reach it**, the solver's, is shown in both endings, to the player who just finished, and only until the celebration closes. It's shown even when it's the same as the player's own.
- **Its own streak, and no Stars**, with the same rules as Word of the day.
- **The Games tab opens on the last game chosen**, which goes back to Word of the day at midnight. _Replaced by AB#113 (27 November 2026): the Games tab opens on a front page with both games and this week's leaderboard._

## How it works at the wall

- **Choosing the game (board E):** the Games list has Word of the day and Number of the day. The chosen one is outlined, and "Who's playing?" shows each Member's card for it.
- **Playing (board F):** a big target, then the numbers left as tiles. Tap a number, a sign, then another number. The two numbers go, the answer joins the end of the row, and the step is listed. The answer is chosen ready for the next step (unless it's the only number left, and not after Undo, Start again or a refused step). Tapping a chosen number again puts it down. The bar under the numbers shows the step being made. "Closest so far" shows the nearest number on the board.
- **A step that isn't allowed** changes nothing, and the bar says why: "That gives a fraction", "That would be less than nothing" or "That gives zero".
- **Undo** takes back the last step, and **Start again** goes back to the six numbers.
- **Finish with…** asks "Which number are you finishing with?", and the tiles become the choices.
- **Got it (board G):** the player's steps beside one way to do it, and the same celebration as Word of the day: the chime, a burst of stars and the family's results.
- **N away (board H):** the same layout without the stars, saying how close it was, with "Next time!".

## Proposed glossary terms

Number of the day, Target and Step, added with AB#90.

## Still open

Nothing. The work is split into AB#90 (the draw and solver, done), AB#91 (playing) and AB#92 (the endings and streak).

# Stop the clock

The third game (AB#132), designed on 26 December 2026. Boards L–O are in this folder.

**Why:** with Word of the day and Number of the day, anyone else in the kitchen can see your answers while you play. A game of skill can be watched without affecting anyone's turn.

## Decided (26 December 2026)

- **Stop a hidden clock at the target time.** The clock shows for the first 2 seconds, then hides.
- **The same target time for everyone each day**, always a whole second, from 5 to 10, and never the same two days running. A new one comes at midnight.
- **Three tries a day each, and the closest counts.** A try is measured to the hundredth of a second.
- **The closest at midnight gets the Win.** A tie gives each of them one, and someone who's the only one to play still wins. Today's Win isn't on the leaderboard until midnight.
- **One try is enough to keep a streak going.** No Stars, as with the other games.
- **A try that's never stopped** ends 5 seconds after the target time and is used up.
- **A try interrupted** by a timer or alarm ringing, or by leaving the page, isn't used up.
- **A Guest** practises with an earlier day's target time, and nothing is kept.
- **No Stop for now while the clock runs**, as it's too easily mistaken for Stop.

# Family Wars

The first game for two people together (AB#198, under AB#197), designed on 26 December 2026. `family-wars.html` is a prototype to play in a browser: its feel, numbers and look are the design. Board P is the front page.

## Decided (26 December 2026)

- **A food fight, not a season's game**, so it suits any time of year. The two throw custard pies across a cake landscape, taking turns.
- **Pull back anywhere on the screen and let go.** The pie goes the other way, harder the further you pull. Dots show the start of the throw. It's the same for everyone, with no extra help for younger players.
- **Two Members, or a Member and a Guest**, as plain characters in their own colours. The Hub picks who throws first.
- **Three hearts each, and the last one standing wins.** A near miss counts as a hit. Nobody can hurt themselves.
- **The landscape is new every game, and the wind is new every throw.** A miss takes a bite out of the cake.
- **Just for fun:** nothing is saved, and it's not on the leaderboard and doesn't count towards a streak.
- **Leaving ends the game**, whether by the menu, or by the Hub going back to Today after two minutes untouched.
- **A timer or alarm ringing pauses it**, and it carries on afterwards.

Characters people make themselves are AB#199; seasonal looks and saved scores are AB#200.

## Choosing what to throw (AB#202, 26 December 2026)

- **Five foods:** custard pie, sprout, jelly, watermelon and a pizza frisbee. They differ in how they fly and land; every hit takes one heart. Their numbers are in `FOODS` in `family-wars.html`.
- **As many of each as you like**, so none may be the obvious best. Over 414 random games every food could reach the other player, and a rough aim hit 53% of the time with the pie, 41% sprout, 65% jelly, 51% watermelon and 41% pizza.
- **The foods are along the bottom while someone's aiming**, with a line on how the chosen one flies, and hide while something's in the air. End game is at the top, beside the wind.
- **Each player starts their turn on the food they threw last**, and a new game starts on the pie.

# Snake

The fifth game (AB#203), designed on 26 December 2026. `snake.html` is a prototype to play in a browser: its feel, numbers and look are the design. Board Q is the front page.

## Decided (26 December 2026)

- **Swipe anywhere to turn**, and keep sliding for the next turn without lifting. Arrow buttons were tried and dropped.
- **A swipe just after a square turns from that square**, rather than waiting for the next: within about a third of a square. The prototype always waits. Added on 29 December 2026, as swipes felt slow on the wall.
- **It wraps round:** off one side and back on the other. Only running into itself ends the game.
- **It starts at 4.5 squares a second**, and each fruit makes it a little faster, to 11 at most.
- **As many goes as you like.** The day's best score gets the Win, once the day is over. A tie gives each of them one, as with Stop the clock.
- **The score so far counts however a game ends**, so nobody loses a good score to End game or the Hub changing screen.
- **A Guest plays just for fun**, and nothing is kept.
- **A timer or alarm ringing pauses it**, and it counts down 3, 2, 1 before carrying on.
