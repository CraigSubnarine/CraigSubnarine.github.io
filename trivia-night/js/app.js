// Trivia Night: the start screen, and picking up where you left off after a reload.
function home() {
  const hosting = store.get('trivia-hosting', null), playing = store.get('trivia-playing', null), fresh = x => x && Date.now() - x.at < 6 * 3600e3;
  const code = h('input', { type: 'text', class: 'codein', maxlength: 16, placeholder: 'CODE', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, 'aria-label': 'Room code to watch', oninput: () => { const c = cleanCode(code.value); if (c !== code.value) code.value = c; } });
  history.replaceState(null, '', location.pathname + (localNet ? '?net=local' : ''));
  show(h('section', { class: 'screen home' },
    h('h1', {}, 'Trivia', h('small', { text: 'Night' })),
    h('p', { class: 'hint center', text: 'Host a quiz for your group, on Discord, WhatsApp or in the same room. Everyone plays on their own phone.' }),
    fresh(hosting) && hosting.g.phase !== 'final' ? h('button', { type: 'button', class: 'primary', text: `Back to your game ${hosting.code}`, onclick: () => startHosting(null, null, hosting.code, hosting).catch(e => toast(e.message)) }) : null,
    fresh(playing) ? h('button', { type: 'button', class: 'primary', text: `Rejoin game ${playing.code}`, onclick: () => joinGame(playing.code, me().name || 'Player').catch(e => { store.del('trivia-playing'); joinScreen(playing.code, e.message); }) }) : null,
    h('button', { type: 'button', class: 'primary big', text: 'Join a game', onclick: () => joinScreen() }),
    h('button', { type: 'button', class: 'big', text: 'Host a trivia night', onclick: libraryScreen }),
    h('details', { class: 'watchbox' }, h('summary', { text: '📺 Big screen' }), h('p', { class: 'hint', text: 'Show the questions and scores on a TV or laptop, or in a Discord stream. Type the room code.' }),
      h('form', { class: 'typed', onsubmit: e => { e.preventDefault(); const c = cleanCode(code.value); if (c.length >= 3) watchGame(c); } }, code, h('button', { type: 'submit', text: 'Watch' }))),
    h('details', { class: 'how' }, h('summary', { text: 'How it works' }), h('ol', {},
      h('li', { text: 'The host makes a quiz: type the questions in, upload a spreadsheet or file, or start from the sample quiz.' }),
      h('li', { text: 'The host opens a room and shares the code or link in the group chat.' }),
      h('li', { text: 'Players join on their phones, alone or in teams, and answer each question before the timer runs out.' }),
      h('li', { text: 'Scores add up round by round, with the final scores at the end.' }))),
    h('a', { class: 'back', href: '/', text: '← Arcade' })));
}
(function boot() {
  const room = cleanCode(new URLSearchParams(location.search).get('room') ?? '');
  const playing = store.get('trivia-playing', null);
  if (room && playing?.code === room && Date.now() - playing.at < 6 * 3600e3 && me().name) joinGame(room, me().name).catch(e => joinScreen(room, e.message));
  else if (room) joinScreen(room);
  else home();
})();
createArcade('trivia-night'); // the feedback flag, over every screen
