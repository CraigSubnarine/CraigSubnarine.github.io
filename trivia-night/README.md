# Trivia Night

Host a quiz night for a group, on Discord, WhatsApp or in the same room. The host runs it from a phone or laptop; everyone answers on their own phone. Plain HTML/CSS/JS, no engine. Its own game, separate from Game Night (which has a quick "Trivia race").
Live at https://craigsubnarine.github.io/trivia-night/ (on the Arcade). Craig asked for it on 2026-12-23: host types or uploads questions, solo or teams, rounds, round and final scores, the usual extras, a sponsor pool that plays ads between rounds, and a room code the organiser can pick (up to 16 letters or numbers).

**What it does**
- **Quizzes:** saved on the host's device. Type questions in the editor, paste lines, upload a CSV (Excel or Google Sheets, commas, semicolons or tabs, with or without a header), a text file or a JSON quiz, or add a round from Open Trivia DB. Export to JSON or CSV. A sample quiz (4 rounds of 8) to try straight away. CSV template in the library.
- **Question types:** multiple choice (2 to 6 answers, shuffled), true or false, typed answer (forgiving: case, accents, "the", small typos; other spellings after `|`, and the host can accept a near miss after the reveal), closest number (closest answers win). Each has its own time, points, an optional picture (https) and a fun fact shown with the answer.
- **Players:** join by code or link (QR code on the lobby screen, share sheet, WhatsApp, copy invite). Solo or 2 to 8 teams with names; players pick a team or the host does; team score added up or averaged. Reloading rejoins with the same points.
- **Scoring:** speed bonus (up to double for fast answers, optional), a joker per player to double one round (optional), round results and overall standings after each round, final podium, results to copy into a group chat, WhatsApp or a CSV. Host can add or take off points by hand, remove a player, pause, add 10 s, skip, reveal early, or let it run itself.
- **Sponsors:** the organiser's pool of ads (name, message, https picture or mp4 video, button link, seconds each) rotates in the lobby, before and after rounds, and with answers if wanted, on the big screen and every phone. A "Sponsor break" button puts the reel on every screen until the host goes back.
- **Big screen:** the host's screen is the presenter view (share it in a Discord stream). Another device can watch with "Big screen" and the code.

## How to run

Serve the Arcade site folder and open `/trivia-night/`, e.g. `npx serve ..`. Rooms need https or localhost (WebCrypto).
- `node tools/check.js`: the rules in Node (files, scoring, teams, jokers, the flow, no answer in the public view before the reveal).
- `node tools/playtest.js`: Playwright. The editor, a host and three players as tabs (`?net=local`), a second host trying the same code, a big screen watching, a joker, a reload mid-game, a sponsor break, an accepted typed answer, all 32 sample questions to the final. Needs `NODE_PATH` to a Playwright install; `CHROME_PATH` if Playwright has no Chromium of its own.
- `?net=local`: rooms between tabs of one browser (each tab is its own player).

## How it's built

- `js/core.js`: random helpers, `tidy`, the name filter, forgiving matching, `safeUrl` (https only for pictures, videos and links).
- `js/quiz.js`: the quiz model, reading and writing files, and the game rules as plain functions on one game object (`join`, `start`, `answer`, `reveal`, `next`, `tick`...). Scores are always worked out from the answers (`tally`), so accepting a typed answer or changing a team fixes everything after it. `publicView` is all anyone else gets: no right answer until the reveal.
- `js/net.js`: rooms over the Arcade's Supabase Realtime (channel `trivia-<code>`). The host broadcasts the public view; players send answers sealed with ECDH + AES-GCM so nobody can read or fake someone else's answer. A code someone is already hosting is refused.
- `js/ui.js` (helpers, timers, sound, the sponsor reel, QR), `js/editor.js` (library, editor, setup), `js/host.js` (hosting, the stage, the big screen watcher), `js/player.js` (phones), `js/app.js` (start screen). Typed text only ever goes in with `textContent`.
- `js/vendor/qrcode.js`: qrcode-generator 2.0.4 (MIT, Kazuhiko Arase), drawn on a canvas.
- The host's game is saved on its device, so a reload offers "Back to your game".
