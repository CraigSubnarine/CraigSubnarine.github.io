// Trivia Night: a player's phone. It shows what the host broadcasts and sends back answers, team picks and jokers.
let P = null; // { room, code, id, name, v, mine: { key: shown text }, hostAway, sig, reel }
// Who this phone is: a random id kept on the device, so a reload rejoins with the same points. (With ?net=local each
// tab is its own player, for the headless test.)
const me = () => {
  let x = store.get('trivia-me', null);
  if (!x?.id) { x = { id: newId(), name: '' }; store.set('trivia-me', x); }
  if (localNet) { let t = sessionStorage.getItem('trivia-tab'); if (!t) sessionStorage.setItem('trivia-tab', t = newId()); x = { ...x, id: t }; }
  return x;
};

function joinScreen(code = '', why = '') {
  const m = me();
  const codeIn = h('input', { type: 'text', class: 'codein', maxlength: 16, value: code, placeholder: 'CODE', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, 'aria-label': 'Room code', oninput: () => { const c = cleanCode(codeIn.value); if (c !== codeIn.value) codeIn.value = c; } });
  const nameIn = h('input', { type: 'text', maxlength: 20, value: m.name, placeholder: 'Your name', autocomplete: 'nickname', 'aria-label': 'Your name' });
  const err = h('p', { class: 'err', text: why });
  const go = h('button', { type: 'submit', class: 'primary big', text: 'Join' });
  const form = h('form', { class: 'screen', onsubmit: async e => {
    e.preventDefault();
    const c = cleanCode(codeIn.value), n = clean(tidy(nameIn.value, 20));
    if (c.length < 3) { err.textContent = 'Type the room code from your host.'; return; }
    if (!n) { err.textContent = 'Type your name.'; return; }
    store.set('trivia-me', { ...store.get('trivia-me', m), name: n });
    go.disabled = true; go.textContent = 'Joining…'; err.textContent = '';
    sfx('join');
    try { await joinGame(c, n); } catch (ex) { err.textContent = ex.message; go.disabled = false; go.textContent = 'Join'; }
  } },
    header('Join a game', home), h('label', { class: 'field' }, 'Room code', codeIn), h('label', { class: 'field' }, 'Your name', nameIn), err, go,
    h('p', { class: 'hint center', text: 'Your host gives you the code. Keep this page open while you play.' }));
  show(form);
  (code ? nameIn : codeIn).focus();
}

async function joinGame(code, name) {
  const { id } = me();
  if (P) P.room.leave();
  P = { code, id, name, v: null, mine: store.get(`trivia-mine-${code}-${id}`, {}), hostAway: false, sig: '', reel: {} };
  const p = P;
  const room = await joinRoom(code, id, name, {
    state(v) { if (P !== p) return; const was = p.v; p.v = v; clockOffset = v.now - Date.now(); cue(was, v); playerScreen(); },
    host(here) { if (P !== p) return; p.hostAway = !here; playerScreen(true); },
    closed(why) { if (P !== p) return; P = null; store.del('trivia-playing'); ask('The game is over', why).then(home); },
  });
  p.room = room;
  store.set('trivia-playing', { code, at: Date.now() });
  history.replaceState(null, '', `?room=${code}${localNet ? '&net=local' : ''}`);
  if (!p.v) show(h('section', { class: 'screen center' }, h('h2', { text: "You're in!" }), h('p', { class: 'hint', text: 'Waiting for the host…' })));
}
function leaveGame() { if (P) { P.room?.leave(); P = null; } store.del('trivia-playing'); home(); }
// Sounds and buzzes when the game moves on.
function cue(was, v) {
  if (was?.phase === v.phase && was?.key === v.key) return;
  if (v.phase === 'question') { sfx('start'); navigator.vibrate?.(60); }
  if (v.phase === 'reveal') { const ok = v.right?.[P.id]; sfx(ok ? 'right' : 'wrong'); navigator.vibrate?.(ok ? [40, 60, 40] : 200); }
  if (v.phase === 'final') sfx('fanfare');
}

function playerScreen(force = false) {
  const p = P, v = p?.v;
  if (!v) return;
  const self = v.players.find(x => x.id === p.id);
  if (!self && v.phase !== 'lobby') return; // (just joined: the next state has us)
  const answered = v.phase === 'question' && (self?.in || p.mine[v.key] !== undefined);
  // Don't rebuild while someone is typing an answer: only the count changes then.
  const sig = JSON.stringify([v.phase, v.key, v.ad, answered, v.left !== null, p.hostAway, v.phase === 'question' ? 0 : v.seq, v.phase === 'lobby' ? v.players.map(x => [x.name, x.team, x.on]) : 0]);
  if (!force && sig === p.sig) { const c = document.querySelector('.pcount'); if (c && v.answered !== undefined) c.textContent = `${v.answered} of ${v.count} answered`; return; }
  p.sig = sig;
  const names = v.settings.teamNames, teams = v.settings.teams;
  const ads = where => { const l = sponsorsFor(v, where); if (!l) return null; const s = JSON.stringify(l); if (p.reel.sig !== s) p.reel = { sig: s, el: sponsorReel(l) }; return p.reel.el; };
  const top = h('header', { class: 'pbar' },
    h('div', { class: 'grow' }, h('b', { text: self?.name ?? p.name }), teams && self ? h('span', { class: `tm t${self.team}`, text: names[self.team] }) : null),
    self ? h('span', { class: 'score', text: `${self.score} pts` }) : null, muteBtn(),
    h('button', { type: 'button', class: 'icon', 'aria-label': 'Leave', text: '✕', onclick: async () => { if (await confirmIt('Leave the game?', 'You can join again with the same code and keep your points.', 'Leave')) leaveGame(); } }));
  const away = p.hostAway ? h('p', { class: 'banner', text: "The host's connection dropped. Hang on, the game carries on when they're back." }) : null;
  let body;
  if (v.ad) body = [h('h2', { class: 'center', text: 'A word from our sponsors' }), ads('lobby') ?? sponsorReel(v.sponsors)];
  else if (v.phase === 'lobby') {
    body = [h('h2', { class: 'center', text: "You're in!" }), h('p', { class: 'center hint', text: `Waiting for the host to start "${v.title}". ${v.players.length} player${v.players.length === 1 ? '' : 's'} in.` }),
      teams ? h('div', { class: 'field' }, v.settings.teamPick ? 'Pick your team' : 'Your team (the host picks)', h('div', { class: 'teampick' }, names.map((n, t) => h('button', { type: 'button', class: `t${t}${self?.team === t ? ' on' : ''}`, disabled: !v.settings.teamPick,
        onclick: () => p.room.send({ t: 'team', team: t }) }, h('b', { text: n }), h('small', { text: `${v.players.filter(x => x.team === t).length} players` }))))) : null,
      ads('lobby')];
  } else if (v.phase === 'intro') {
    const can = v.settings.jokers && self && self.joker === null;
    body = [h('p', { class: 'kicker center', text: `Round ${v.r + 1} of ${v.rounds}` }), h('h1', { class: 'center', text: v.roundName }), h('p', { class: 'center hint', text: `${v.introCount} questions` }),
      self?.joker === v.r ? h('p', { class: 'joker on', text: '🃏 Joker played: double points this round!' }) : null,
      can ? h('button', { type: 'button', class: 'joker-btn', onclick: () => { p.room.send({ t: 'joker', r: v.r }); toast('Joker played!'); } }, h('b', { text: '🃏 Play my joker' }), h('small', { text: 'Double points this round. One joker per game.' })) : null,
      v.settings.jokers && self?.joker !== null && self?.joker !== v.r ? h('p', { class: 'hint center', text: `You played your joker on round ${self.joker + 1}.` }) : null,
      ads('intro')];
  } else if (v.phase === 'question') {
    const q = v.q;
    const send = (a, label) => { p.mine[v.key] = label; store.set(`trivia-mine-${p.code}-${p.id}`, p.mine); p.room.send({ t: 'ans', key: v.key, a }); navigator.vibrate?.(30); playerScreen(true); };
    let ctl;
    if (answered) ctl = h('div', { class: 'locked' }, h('b', { text: 'Locked in' }), p.mine[v.key] !== undefined ? h('p', { text: p.mine[v.key] }) : null, h('p', { class: 'hint pcount', text: `${v.answered} of ${v.count} answered` }));
    else if (v.left !== null) ctl = h('p', { class: 'banner', text: 'Paused by the host' });
    else if (q.options.length) ctl = h('div', { class: `popts n${q.options.length}` }, q.options.map((o, i) => h('button', { type: 'button', class: `opt c${i}`, onclick: () => send(i, o) }, h('span', { class: 'shape', text: SHAPES[i] }), h('span', { class: 'ot', text: o }))));
    else {
      const inp = h('input', { type: q.type === 'number' ? 'number' : 'text', inputmode: q.type === 'number' ? 'decimal' : 'text', maxlength: 80, placeholder: q.type === 'number' ? 'Your number' : 'Your answer', autocomplete: 'off', 'aria-label': 'Your answer', enterkeyhint: 'send' });
      ctl = h('form', { class: 'typed', onsubmit: e => { e.preventDefault(); const a = q.type === 'number' ? inp.value.trim() : tidy(inp.value); if (!a || (q.type === 'number' && !Number.isFinite(Number(a)))) return; send(a, a); } }, inp, h('button', { type: 'submit', class: 'primary', text: 'Send' }));
      setTimeout(() => inp.focus(), 50);
    }
    body = [h('p', { class: 'kicker', text: `${v.roundName} · ${v.qi + 1} of ${v.qn}${self?.joker === v.r ? ' · 🃏 x2' : ''}` }), timerEl(v), h('h2', { class: 'pq', text: q.q }),
      q.image ? h('img', { class: 'qimg', src: q.image, alt: '', referrerpolicy: 'no-referrer' }) : null, ctl];
  } else if (v.phase === 'reveal') {
    const q = v.q, ok = v.right?.[p.id], didAnswer = p.mine[v.key] !== undefined || (v.right && p.id in v.right), pts = v.pts?.[p.id] ?? 0;
    const pl = rankPlayers(v).find(x => x.id === p.id);
    body = [h('div', { class: `verdict ${ok ? 'ok' : 'no'}` }, h('b', { text: ok ? 'Right!' : didAnswer ? 'Not this time' : 'Too slow!' }), ok ? h('span', { text: `+${pts}${self?.joker === v.r ? ' (joker x2)' : ''}` }) : null),
      h('p', { class: 'center' }, 'The answer: ', h('b', { text: q.options.length ? q.options[q.answer] : q.answer })),
      p.mine[v.key] !== undefined && !ok ? h('p', { class: 'center hint', text: `You said: ${p.mine[v.key]}` }) : null,
      q.note ? h('p', { class: 'fact', text: `💡 ${q.note}` }) : null,
      pl ? h('p', { class: 'center big', text: `You're ${placeText(pl.place)} of ${v.players.length}` }) : null,
      ads('reveal')];
  } else if (v.phase === 'roundEnd' || v.phase === 'final') {
    const fin = v.phase === 'final', pl = rankPlayers(v).find(x => x.id === p.id), myTeam = teams && self ? v.teams.find(t => t.t === self.team) : null;
    body = [h('p', { class: 'kicker center', text: fin ? v.title : `Round ${v.r + 1} of ${v.rounds}` }), h('h1', { class: 'center', text: fin ? 'Final scores' : `${v.roundName} done` }),
      pl ? h('div', { class: 'mine' }, h('b', { text: fin ? (pl.place === 1 ? '🏆 You won!' : `You came ${placeText(pl.place)}`) : `You're ${placeText(pl.place)}` }), h('span', { text: `${pl.score} pts${fin ? '' : ` · ${self.rs} this round`}` })) : null,
      myTeam ? h('p', { class: 'center' }, h('span', { class: `tm t${myTeam.t}`, text: myTeam.name }), ` is ${placeText(myTeam.place)} with ${myTeam.score}`) : null,
      teams ? board(v.teams) : null,
      board(rankPlayers(v), { me: p.id, max: 10 }),
      !fin ? ads('roundEnd') : h('button', { type: 'button', text: 'Back to the start', onclick: leaveGame })];
  }
  show(h('section', { class: `player ph-${v.phase}` }, top, away, h('div', { class: 'pbody' }, body)));
}
