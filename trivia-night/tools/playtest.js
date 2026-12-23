// Playwright: the real screens, a host and several players as tabs of one browser (?net=local), a big screen that
// watches, the quiz editor, and a whole game played through to the final scores. Run from the Arcade site folder's
// game: node tools/playtest.js. Screenshots go to $PLAYTEST_OUT (default /tmp/trivia-playtest), never the repo.
// Needs Playwright (NODE_PATH to a global install); CHROME_PATH points at a Chromium if Playwright has none.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const { serve } = require('./server');
const OUT = process.env.PLAYTEST_OUT || '/tmp/trivia-playtest';
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); if (!ok) fails++; };
const errors = [];
const noise = t => /ERR_(TUNNEL|NAME|CONNECTION|INTERNET|PROXY|CERT)|net::|Failed to load resource|fonts\.g|jsdelivr|supabase/i.test(t);

(async () => {
  const site = await serve(path.join(__dirname, '../..'));
  const base = `${site.url}/trivia-night/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const open = async (url, name, phone = false) => {
    const p = await ctx.newPage();
    if (phone) await p.setViewportSize({ width: 390, height: 800 });
    p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !noise(m.text())) errors.push(`${name}: ${m.text()}`); });
    await p.goto(url);
    return p;
  };
  const shot = (p, n) => p.screenshot({ path: path.join(OUT, `${n}.png`) });

  // ---------- The editor ----------
  const ed = await open(`${base}?net=local`, 'editor');
  await ed.click('text=Host a trivia night');
  await ed.click('text=+ New quiz');
  await ed.click('text=+ Question');
  await ed.fill('dialog textarea', 'Which is the biggest planet?');
  await ed.fill('dialog input[placeholder="The right answer"]', 'Jupiter');
  const wrongs = ed.locator('dialog .wrongs input');
  await wrongs.nth(0).fill('Mars'); await wrongs.nth(1).fill('Venus');
  await ed.click('dialog >> text=Save');
  await ed.waitForTimeout(200);
  check('editor: add a multiple choice question', await ed.locator('.qlist li').count() === 1 && (await ed.textContent('.qlist')).includes('Jupiter'));
  await ed.click('text=+ Question');
  await ed.selectOption('dialog select', 'tf');
  await ed.fill('dialog textarea', 'Bats are blind.');
  await ed.click('dialog .seg >> text=False');
  await ed.click('dialog >> text=Save');
  await ed.waitForTimeout(200);
  check('editor: add a true or false question', await ed.locator('.qlist li').count() === 2);
  await ed.click('text=+ Question');
  await ed.click('dialog >> text=Save');
  check('editor: an empty question is refused with a reason', (await ed.textContent('dialog .err')).length > 5);
  await ed.click('dialog >> text=Cancel');
  await ed.click('text=+ Add a round');
  check('editor: add a round', await ed.locator('.round').count() === 2);
  await ed.click('header.top button[aria-label=Back]');
  await ed.click('text=📋 Paste questions');
  await ed.fill('dialog textarea', '# Pasted\nCapital of Peru? | Lima | Cusco | Quito\nHow many legs has a spider? | ~8\nWho wrote Hamlet? | Shakespeare; William Shakespeare');
  await ed.click('dialog >> text=Add them');
  await ed.waitForSelector('.round');
  check('library: pasted questions become a quiz', (await ed.textContent('#app')).includes('Who wrote Hamlet?'));
  await ed.click('header.top button[aria-label=Back]');
  check('library lists both quizzes', await ed.locator('.cards li').count() === 2);
  await shot(ed, 'library');
  await ed.close();

  // ---------- Hosting: room code, teams, a sponsor ----------
  const host = await open(`${base}?net=local`, 'host');
  await host.click('text=Host a trivia night');
  await host.click('text=Try the sample quiz');
  await host.fill('.codein', 'pub quiz 2026!');
  check('room code: letters and numbers, up to 16', (await host.inputValue('.codein')) === 'PUBQUIZ2026');
  await host.click('.seg >> text="2"');
  await host.click('text=+ Add a sponsor');
  await host.fill('dialog input[placeholder="Sponsor\'s name"]', "Sam's Bar");
  await host.fill('dialog textarea', '2-for-1 wings all night');
  await host.fill('dialog input[placeholder="https://… where the button goes"]', 'javascript:alert(1)');
  await host.click('dialog >> text=Save');
  check('sponsor: non-https links refused', (await host.textContent('dialog .err')).includes('https'));
  await host.fill('dialog input[placeholder="https://… where the button goes"]', 'https://example.com/wings');
  await host.click('dialog >> text=Save');
  await host.waitForTimeout(200);
  check('sponsor added to the pool', (await host.textContent('#app')).includes("Sam's Bar"));
  await host.click('text=Open the room');
  await host.waitForSelector('.bigcode');
  check('lobby shows the code and a QR code', (await host.textContent('.bigcode')) === 'PUBQUIZ2026' && await host.locator('canvas.qr').count() === 1);
  check('lobby plays the sponsor', (await host.textContent('.stage')).includes('2-for-1 wings'));

  // A second host can't take the same code
  const host2 = await open(`${base}?net=local`, 'host2');
  await host2.click('text=Host a trivia night'); await host2.click('text=Try the sample quiz');
  await host2.fill('.codein', 'PUBQUIZ2026'); await host2.click('text=Open the room');
  await host2.waitForFunction(() => document.querySelector('.err')?.textContent.includes('already hosting'), null, { timeout: 8000 }).catch(() => {});
  check('a code in use is refused', (await host2.textContent('.err')).includes('already hosting'));
  await host2.close();

  // ---------- Players join ----------
  const names = ['Ann', 'Bob', 'Cy'];
  const players = [];
  for (const n of names) {
    const p = await open(`${base}?room=PUBQUIZ2026&net=local`, n, true);
    await p.waitForSelector('input[aria-label="Your name"]', { timeout: 5000 }).catch(async () => { console.log('join page:', (await p.textContent('#app')).slice(0, 200)); });
    await p.fill('input[aria-label="Your name"]', n);
    await p.click('button:has-text("Join")');
    await p.waitForSelector('.ph-lobby', { timeout: 10000 });
    players.push(p);
  }
  await host.waitForFunction(() => document.querySelectorAll('.teamcol li').length === 3, null, { timeout: 5000 }).catch(() => {});
  check('host sees all three players on teams', await host.locator('.teamcol li').count() === 3);
  await players[2].click('.teampick button.t1');
  await players[2].waitForSelector('.teampick button.t1.on', { timeout: 4000 }).catch(() => {});
  check('a player picks a team', await players[2].locator('.teampick button.t1.on').count() === 1);
  check('players see the sponsor with its link', await players[0].locator('.sponsor a[href="https://example.com/wings"][target=_blank]').count() === 1);
  await shot(host, 'host-lobby'); await shot(players[0], 'player-lobby');

  // Big screen watcher
  const tv = await open(`${base}?net=local`, 'tv');
  await tv.click('summary:has-text("Big screen")');
  await tv.fill('.watchbox .codein', 'PUBQUIZ2026');
  await tv.click('.watchbox button:has-text("Watch")');
  await tv.waitForSelector('.bigcode', { timeout: 6000 }).catch(() => {});
  check('big screen shows the lobby', await tv.locator('.bigcode').count() === 1);

  // ---------- Start; a joker ----------
  await host.click('text=Start the quiz');
  await players[0].waitForSelector('.joker-btn');
  await players[0].click('.joker-btn');
  await players[0].waitForSelector('.joker.on', { timeout: 4000 }).catch(() => {});
  check('joker played', await players[0].locator('.joker.on').count() === 1);
  await host.click('text=Start round 1');

  // ---------- Play every question ----------
  let q = 0, leaked = false, reloaded = false, accepted = false, adOk = false;
  for (let guard = 0; guard < 200; guard++) {
    const phase = await host.evaluate(() => H.g.phase);
    if (phase === 'final') break;
    if (phase === 'question') {
      q++;
      const answerIdx = await host.evaluate(() => H.g.layout[H.g.r][H.g.qi].correct);
      for (const [k, p] of players.entries()) {
        await p.waitForSelector('.ph-question .popts, .ph-question form.typed', { timeout: 6000 });
        if (k === 0 && q === 1) { // the player's page never holds the answer before the reveal
          leaked = await p.evaluate(() => JSON.stringify(P.v).includes('"right"') || P.v.q.answer !== undefined);
        }
        if (await p.locator('.popts').count()) await p.locator('.popts .opt').nth(k === 2 ? (answerIdx + 1) % (await p.locator('.popts .opt').count()) : answerIdx).click();
        else {
          const typ = await host.evaluate(() => curQ(H.g).type), ans = await host.evaluate(() => shown(curQ(H.g).answer));
          await p.fill('form.typed input', typ === 'number' ? String(Number(ans) + k) : k === 1 ? 'something close' : ans);
          await p.click('form.typed button');
        }
        await p.waitForSelector('.locked, .verdict', { timeout: 4000 }).catch(async e => { await shot(p, 'stuck'); console.log('stuck:', names[k], q, await host.evaluate(() => [H.g.phase, curKey(H.g), curQ(H.g).type])); throw e; });
      }
      await host.waitForFunction(() => H.g.phase === 'reveal', null, { timeout: 5000 });
      if (q === 1) {
        await players[0].waitForSelector('.verdict', { timeout: 4000 });
        check('right answer: points with the joker', (await players[0].textContent('.verdict')).includes('joker'));
        check('wrong answer says so', (await players[2].locator('.verdict.no').count()) === 1);
        await shot(host, 'host-reveal'); await shot(players[0], 'player-reveal');
        await tv.waitForSelector('.stage.reveal', { timeout: 4000 }).catch(() => {});
        check('big screen follows the game', await tv.locator('.stage.reveal').count() === 1);
      }
      if (!accepted && await host.locator('.guesses button:has-text("Accept")').count()) {
        await host.locator('.guesses button:has-text("Accept")').first().click();
        await host.waitForTimeout(300);
        accepted = await host.evaluate(() => H.g.history.at(-1).accepted.length === 1);
        check('host accepts a near-miss typed answer', accepted);
      }
      if (q === 3 && !reloaded) { // a player reloads mid-game and keeps their points
        const before = await host.evaluate(() => tally(H.g).total);
        await players[1].reload();
        await players[1].waitForSelector('.player', { timeout: 10000 });
        const id = await players[1].evaluate(() => P?.id);
        check('a reloaded player rejoins with their points', !!id && before[id] !== undefined && Object.keys(await host.evaluate(() => H.g.players)).length === 3);
        reloaded = true;
      }
    }
    if (phase === 'roundEnd' && !adOk) {
      await host.click('text=📣 Sponsor break');
      await host.waitForSelector('.stage.adbreak', { timeout: 3000 }).catch(() => {});
      await players[1].waitForSelector('.pbody h2:has-text("sponsors")', { timeout: 4000 }).catch(() => {});
      adOk = (await host.locator('.stage.adbreak').count()) === 1 && (await players[1].locator('.sponsor').count()) === 1;
      check('sponsor break shows on every screen', adOk);
      await shot(host, 'host-adbreak');
      await host.click('text=◀ Back to the quiz');
      await host.waitForSelector('.stage.roundEnd', { timeout: 3000 });
      await shot(host, 'host-roundend'); await shot(players[0], 'player-roundend');
    }
    await host.locator('.controls button.primary').click();
    await host.waitForTimeout(80);
  }
  check('no answer reaches a phone before the reveal', !leaked);
  check(`played all ${q} questions to the final`, q === 32 && await host.evaluate(() => H.g.phase) === 'final');
  await players[0].waitForSelector('.ph-final', { timeout: 5000 });
  const res = await host.evaluate(() => resultsText(H.g));
  check('results text has the teams and every player', names.every(n => res.includes(n)) && res.includes('Team'));
  check('phones show the final place', (await players[0].textContent('.mine')).match(/won|came/) !== null);
  await shot(host, 'host-final'); await shot(players[0], 'player-final'); await shot(tv, 'tv-final');

  // ---------- Ending ----------
  await host.click('text=Finish');
  await players[1].waitForSelector('dialog[open]', { timeout: 5000 }).catch(() => {});
  check('players are told the game ended', (await players[1].textContent('body')).includes('The host ended the game'));

  check('no page errors', !errors.length, errors.slice(0, 5).join(' | '));
  await browser.close(); site.close();
  console.log(fails ? `\n${fails} failed` : '\nall passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
