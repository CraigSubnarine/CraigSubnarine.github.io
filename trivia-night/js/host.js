// Trivia Night: hosting. The host's browser keeps the game (js/quiz.js), broadcasts publicView() to the room, and
// shows the big presenter screen with the host's controls. A big screen that only watches uses the same stage.
let H = null; // { g, room, code, link, reel, timers }
const joinLink = code => `${location.origin}${location.pathname}?room=${code}${localNet ? '&net=local' : ''}`;
const inviteText = (title, code) => `Join my trivia night "${title}"! Open the link, or go to ${location.host}${location.pathname} and type the code ${code}.`;

async function startHosting(quiz, settings, code, saved = null) {
  const g = saved?.g ?? newGame(quiz, settings);
  const ev = {
    join(id, name) { const why = join(g, id, name); if (!why) { sfx('join'); changed(); } return why; },
    joined() { changed(); },
    msg(id, m) {
      const now = Date.now();
      if (m.t === 'ans' && answer(g, id, m.key, m.a, now)) { tick(g, now); changed(); }
      else if (m.t === 'team' && g.phase === 'lobby' && setTeam(g, id, m.team)) changed();
      else if (m.t === 'joker' && playJoker(g, id, m.r)) changed();
    },
    presence(ids) {
      let diff = false;
      for (const [id, p] of Object.entries(g.players)) { const on = ids.has(id); if (p.on !== on) { p.on = on; diff = true; } }
      if (diff) changed();
    },
  };
  let room = null;
  for (let k = 0; !room; k++) {
    const c = code ?? newCode();
    try { room = await hostRoom(c, ev, !!saved); }
    catch (e) { if (code || k >= 3 || !/already hosting/.test(e.message)) throw e; }
  }
  if (H) stopHosting(false);
  H = { g, room, code: room.code, link: joinLink(room.code), reel: {}, sent: 0, pending: null };
  H.ticker = setInterval(() => { if (tick(g, Date.now())) { sfx(g.phase === 'reveal' ? 'right' : 'start'); changed(); } }, 300);
  H.beat = setInterval(() => broadcast(), 5000); // (for anyone who missed a message)
  clockOffset = 0;
  changed();
}
function stopHosting(close = true) {
  if (!H) return;
  clearInterval(H.ticker); clearInterval(H.beat);
  if (close) { H.room.close(); store.del('trivia-hosting'); }
  H = null;
}
// Something changed: tell the room (at most every 120 ms), save, and redraw.
function changed() {
  if (!H) return;
  clearTimeout(H.pending);
  const wait = Math.max(0, 120 - (Date.now() - H.sent));
  H.pending = setTimeout(() => { if (!H) return; broadcast(); store.set('trivia-hosting', { g: H.g, code: H.code, at: Date.now() }); hostScreen(); }, wait);
}
function broadcast() { if (!H) return; H.sent = Date.now(); H.room.state(publicView(H.g, Date.now())); }
const act = fn => () => { if (!H) return; const now = Date.now(); if (fn(H.g, now) !== false) { changed(); } };

// ---------- The stage: what the big screen shows (host and watchers) ----------
function reel(list, key) {
  // The same reel keeps playing across redraws, so a joining player doesn't restart the ad.
  const store_ = H?.reel ?? (watch.reel ??= {});
  const sig = JSON.stringify(list) + key;
  if (store_[key]?.sig !== sig) store_[key] = { sig, el: sponsorReel(list, true) };
  return store_[key].el;
}
function stageView(v, host) {
  const names = v.settings.teamNames, teams = v.settings.teams;
  const ads = where => { const l = sponsorsFor(v, where); return l ? reel(l, 'stage') : null; };
  if (v.ad) return h('div', { class: 'stage adbreak' }, h('h2', { class: 'center', text: 'A word from our sponsors' }), reel(v.sponsors, 'stage'));
  const players = rankPlayers(v);
  if (v.phase === 'lobby') {
    const link = joinLink(v.code ?? H?.code);
    return h('div', { class: 'stage lobby' },
      h('div', { class: 'joinbox' }, h('p', { text: 'Join on your phone' }), h('div', { class: 'bigcode', text: v.code ?? H?.code, style: `font-size: clamp(2rem, ${Math.min(7, 64 / String(v.code ?? H?.code).length).toFixed(1)}vw, 4.6rem)` }), h('p', { class: 'url', text: link.replace(/^https:\/\//, '') }), qrCanvas(link, 240)),
      h('div', { class: 'who' }, h('h2', { text: v.players.length ? `${v.players.length} player${v.players.length === 1 ? '' : 's'} in` : 'Waiting for players…' }),
        teams ? h('div', { class: 'teamcols' }, names.map((n, t) => h('div', { class: `teamcol t${t}` }, h('h3', { text: n }), h('ul', {}, v.players.filter(p => p.team === t).map(p => h('li', { class: p.on ? '' : 'off', text: p.name }))))))
          : h('ul', { class: 'chips' }, v.players.map(p => h('li', { class: p.on ? '' : 'off', text: p.name })))),
      ads('lobby'));
  }
  if (v.phase === 'intro') return h('div', { class: 'stage intro' },
    h('p', { class: 'kicker', text: `Round ${v.r + 1} of ${v.rounds}` }), h('h1', { text: v.roundName }), h('p', { text: `${v.introCount} questions` }),
    v.settings.jokers ? h('p', { class: 'joker', text: `🃏 Want double points on this round? Play your joker now.${v.players.filter(p => p.joker === v.r).length ? ` Played by ${v.players.filter(p => p.joker === v.r).map(p => p.name).join(', ')}.` : ''}` }) : null,
    ads('intro'));
  if (v.phase === 'question' || v.phase === 'reveal') {
    const q = v.q, rev = v.phase === 'reveal';
    const max = rev && v.counts ? Math.max(1, ...v.counts) : 1;
    return h('div', { class: `stage q ${v.phase}` },
      h('div', { class: 'qhead' }, h('span', { class: 'kicker', text: `${v.roundName} · ${v.qi + 1} of ${v.qn}` }), !rev ? h('span', { class: 'count', text: `${v.answered} of ${v.count} answered` }) : h('span', { class: 'count', text: `${v.answered} answered` })),
      !rev ? Object.assign(timerEl(v, true), { className: 'timer big beep' }) : null,
      h('h1', { class: 'question', text: q.q }),
      q.image ? h('img', { class: 'qimg', src: q.image, alt: '', referrerpolicy: 'no-referrer' }) : null,
      q.options.length ? h('div', { class: `opts n${q.options.length}` }, q.options.map((o, i) => h('div', { class: `opt c${i}${rev ? (i === q.answer ? ' right' : ' dim') : ''}` },
        h('span', { class: 'shape', text: SHAPES[i] }), h('span', { class: 'ot', text: o }),
        rev ? h('span', { class: 'cnt' }, h('i', { style: `transform:scaleX(${v.counts[i] / max})` }), h('b', { text: v.counts[i] })) : null)))
        : !rev ? h('p', { class: 'typehint', text: q.type === 'number' ? 'Type a number on your phone. Closest wins!' : 'Type your answer on your phone.' }) : null,
      rev && !q.options.length ? h('div', { class: 'answer' }, h('small', { text: 'The answer' }), h('b', { text: q.answer })) : null,
      rev && v.guesses?.length ? h('div', { class: 'guesses' }, h('h3', { text: q.type === 'number' ? 'Closest guesses' : 'What people typed' }),
        h('ul', {}, v.guesses.slice(0, 16).map(x => h('li', { class: x.ok ? 'ok' : '' }, h('span', { text: x.text }), x.n > 1 ? h('small', { text: `×${x.n}` }) : null,
          host && q.type === 'text' ? h('button', { type: 'button', class: 'mini', text: x.ok ? (q.accepted.some(a => norm(a) === norm(x.text)) ? 'Undo' : '✓') : 'Accept', disabled: x.ok && !q.accepted.some(a => norm(a) === norm(x.text)),
            onclick: () => { accept(H.g, x.text, !x.ok); changed(); } }) : null)))) : null,
      rev && q.note ? h('p', { class: 'fact', text: `💡 ${q.note}` }) : null,
      rev ? h('div', { class: 'gotit' }, (() => { const got = players.filter(p => v.right?.[p.id]); return got.length ? [h('b', { text: `${got.length} got it: ` }), got.map(p => `${p.name} +${v.pts[p.id]}`).join(' · ')] : h('b', { text: 'Nobody got that one!' }); })()) : null,
      rev ? board(players, { max: 5, teamNames: teams ? names : null }) : null,
      rev ? ads('reveal') : null);
  }
  if (v.phase === 'roundEnd' || v.phase === 'final') {
    const fin = v.phase === 'final';
    const top = fin && (teams ? v.teams : players).slice(0, 3);
    return h('div', { class: `stage ${v.phase}` },
      h('p', { class: 'kicker', text: fin ? v.title : `Round ${v.r + 1} of ${v.rounds}` }),
      h('h1', { text: fin ? 'Final scores' : `${v.roundName}: results` }),
      fin ? h('div', { class: 'podium' }, [1, 0, 2].map(k => top[k] ? h('div', { class: `pod p${k + 1}` }, h('span', { class: 'medal', text: ['🥇', '🥈', '🥉'][k] }), h('b', { text: top[k].name }), h('span', { text: top[k].score }), h('div', { class: 'step' })) : null)) : null,
      h('div', { class: 'boards' },
        teams ? h('div', {}, h('h3', { text: fin ? 'Teams' : 'Teams this round' }), board(fin ? v.teams : v.roundTeams)) : null,
        !fin ? h('div', {}, h('h3', { text: 'Best this round' }), board(rankPlayers(v, 'rs'), { max: 10, teamNames: teams ? names : null })) : null,
        h('div', {}, h('h3', { text: fin ? 'Players' : 'Overall' }), board(players, { max: fin ? 0 : 10, teamNames: teams ? names : null })),
        !fin && teams ? h('div', {}, h('h3', { text: 'Teams overall' }), board(v.teams)) : null),
      !fin ? ads('roundEnd') : null);
  }
  return h('div', { class: 'stage' });
}

// ---------- The host's screen ----------
function hostScreen() {
  if (!H) return;
  const g = H.g, v = { ...publicView(g, Date.now()), code: H.code };
  const ph = g.phase, last = g.r === g.quiz.rounds.length - 1, lastQ = g.qi === g.quiz.rounds[g.r].questions.length - 1;
  const btn = (text, fn, cls = '') => h('button', { type: 'button', class: cls, text, onclick: fn });
  const adBtn = g.settings.sponsors.length ? btn(g.ad ? '◀ Back to the quiz' : '📣 Sponsor break', () => { g.ad = !g.ad; g.seq++; changed(); }) : null;
  let ctl = [];
  if (ph === 'lobby') ctl = [btn('Invite', () => shareText(inviteText(g.quiz.title, H.code), H.link)), btn('WhatsApp', () => window.open(waLink(`${inviteText(g.quiz.title, H.code)} ${H.link}`), '_blank', 'noopener')), btn('Copy link', () => copyText(`${inviteText(g.quiz.title, H.code)} ${H.link}`, 'Invite copied')),
    g.settings.teams ? btn('Shuffle teams', act(gg => shuffleTeams(gg))) : null, adBtn, btn(`Start the quiz${Object.keys(g.players).length ? '' : ' (waiting for players)'}`, act(gg => { if (!start(gg)) { toast('Wait for at least one player to join.'); return false; } sfx('start'); }), 'primary')];
  else if (ph === 'intro') ctl = [adBtn, btn(`Start round ${g.r + 1}`, act((gg, now) => { next(gg, now); sfx('start'); }), 'primary')];
  else if (ph === 'question') ctl = [btn(g.left !== null ? '▶ Resume' : '⏸ Pause', act(pause)), btn('+10 s', act((gg, now) => addTime(gg, 10, now))), btn('Skip', act(skip)), btn('Reveal now', act((gg, now) => { reveal(gg, now); sfx('right'); }), 'primary')];
  else if (ph === 'reveal') ctl = [g.settings.auto && g.autoAt ? h('span', { class: 'hint', text: 'Next question in a few seconds…' }) : null, btn(lastQ ? 'Round results' : 'Next question', act((gg, now) => { next(gg, now); if (gg.phase === 'question') sfx('start'); }), 'primary')];
  else if (ph === 'roundEnd') ctl = [adBtn, btn(last ? 'Final scores 🏆' : 'Next round', act((gg, now) => { next(gg, now); if (gg.phase === 'final') sfx('fanfare'); }), 'primary')];
  else if (ph === 'final') ctl = [btn('Copy results', () => copyText(resultsText(g), 'Results copied, paste them in your group chat')), btn('WhatsApp', () => window.open(waLink(resultsText(g)), '_blank', 'noopener')),
    btn('Download CSV', () => download(`${g.quiz.title.replace(/[^\w -]+/g, '') || 'results'}-results.csv`, resultsCSV(g), 'text/csv')), btn('Play again', act(gg => playAgain(gg))), btn('Finish', endGame, 'primary')];
  show(h('section', { class: 'host' },
    h('header', { class: 'bar' },
      h('span', { class: 'title', text: g.quiz.title }), h('span', { class: 'codechip', text: H.code, title: 'Room code' }),
      h('div', { class: 'right' }, muteBtn(), btn(`👥 ${Object.keys(g.players).length}`, playersDialog, 'icon wide'), btn('⋯', hostMenu, 'icon'))),
    stageView(v, true),
    h('footer', { class: 'controls' }, ctl)));
}
function hostMenu() {
  ask('Host menu', h('div', { class: 'stack' },
    h('p', { class: 'hint', text: `Room ${H.code}. Players join at ${H.link.replace(/^https:\/\//, '')}. To show the game on a TV or in a Discord stream, share this screen, or open the game on another device and pick "Big screen".` }),
    h('button', { type: 'button', text: 'Copy the invite', onclick: () => copyText(`${inviteText(H.g.quiz.title, H.code)} ${H.link}`, 'Invite copied') }),
    H.g.phase !== 'lobby' && H.g.phase !== 'final' ? h('button', { type: 'button', text: 'Skip to the final scores', onclick: async () => { if (await confirmIt('Skip to the final scores?', 'The questions not played yet are left out.', 'Skip')) { H.g.phase = 'final'; H.g.ad = false; sfx('fanfare'); changed(); } } }) : null,
    h('button', { type: 'button', class: 'danger', text: 'End the game', onclick: endGame })), [{ label: 'Close', value: null }]);
}
async function endGame() {
  if (H?.g.phase !== 'final' && !(await confirmIt('End the game for everyone?', 'Players see that the game is over.', 'End it'))) return;
  document.querySelectorAll('dialog').forEach(d => d.close());
  stopHosting(true); home();
}
function playersDialog() {
  const g = H.g, { total } = tally(g);
  const list = Object.entries(g.players).sort((a, b) => total[b[0]] - total[a[0]]);
  const body = h('div', { class: 'stack' },
    list.length ? h('ul', { class: 'plist' }, list.map(([id, p]) => h('li', { class: p.on ? '' : 'off' },
      h('div', { class: 'grow' }, h('b', { text: p.name }), h('small', { text: `${total[id]} pts${p.on ? '' : ' · away'}${g.jokers[id] !== undefined ? ` · joker on round ${g.jokers[id] + 1}` : ''}${g.adjust[id] ? ` · ${g.adjust[id] > 0 ? '+' : ''}${g.adjust[id]} by host` : ''}` })),
      g.settings.teams ? h('select', { 'aria-label': 'Team', onchange: e => { setTeam(g, id, +e.target.value, true); changed(); } }, g.settings.teamNames.map((n, t) => h('option', { value: t, text: n, selected: t === p.team }))) : null,
      h('button', { type: 'button', class: 'mini', text: '−50', onclick: () => { adjust(g, id, -50); changed(); d(); } }),
      h('button', { type: 'button', class: 'mini', text: '+50', onclick: () => { adjust(g, id, 50); changed(); d(); } }),
      h('button', { type: 'button', class: 'mini danger', text: 'Remove', onclick: async () => { if (await confirmIt(`Remove ${p.name}?`, 'They leave the game and their points go.', 'Remove')) { kick(g, id); H.room.kick(id, 'The host removed you from this game.'); changed(); } } }))))
      : h('p', { class: 'hint', text: 'Nobody has joined yet.' }),
    h('p', { class: 'hint', text: '+50 and −50 change a score by hand, for a bonus or a mistake.' }));
  const d = () => { document.querySelector('dialog.dlg')?.close(); setTimeout(playersDialog, 60); };
  ask(`Players (${list.length})`, body, [{ label: 'Close', value: null }]);
}

// ---------- A big screen that only watches ----------
const watch = { ch: null, reel: {} };
async function watchGame(code) {
  const ch = openChannel(`trivia-${code}`, `watch-${newId()}`);
  try { await ch.ready; } catch (e) { toast(e.message); return home(); }
  await ch.track({ watch: true });
  watch.ch = ch;
  let v = null, last = '';
  const draw = () => {
    if (!v) return show(h('section', { class: 'screen center' }, h('h2', { text: `Looking for game ${code}…` }), h('p', { class: 'hint', text: 'This screen shows the questions and scores. Players use their phones.' }), h('button', { type: 'button', text: 'Back', onclick: () => { ch.close(); home(); } })));
    const sig = JSON.stringify({ ...v, now: 0, hk: 0 });
    if (sig === last) return; last = sig;
    show(h('section', { class: 'host watch' }, h('header', { class: 'bar' }, h('span', { class: 'title', text: v.title }), h('span', { class: 'codechip', text: code }), h('div', { class: 'right' }, muteBtn(), h('button', { type: 'button', class: 'icon', text: '✕', 'aria-label': 'Stop watching', onclick: () => { ch.close(); watch.ch = null; home(); } }))), stageView({ ...v, code }, false)));
  };
  ch.on('state', s => { const was = v?.phase; v = s; clockOffset = s.now - Date.now(); if (was !== s.phase) sfx(s.phase === 'question' ? 'start' : s.phase === 'final' ? 'fanfare' : 'tick'); draw(); });
  ch.on('closed', () => { ch.close(); ask('The game is over', 'The host ended the game.').then(home); });
  ch.on('up', () => ch.send('sync', {}));
  ch.send('sync', {});
  draw();
  setTimeout(() => { if (!v) toast(`No game with the code ${code} answered yet. Check the code.`); }, 6000);
}
