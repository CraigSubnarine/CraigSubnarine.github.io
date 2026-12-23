// Trivia Night: the host's side before a game. The quiz library (saved on this device), the quiz editor, reading
// files and pasted questions, Open Trivia DB rounds, and the game setup (room code, teams, scoring, sponsors).
const lib = {
  all: () => store.get('trivia-quizzes', []),
  save(quiz) { const all = lib.all().filter(q => q.id !== quiz.id); quiz.updated = Date.now(); all.unshift(quiz); if (!store.set('trivia-quizzes', all)) toast("Couldn't save: this device's storage is full."); },
  del: id => store.set('trivia-quizzes', lib.all().filter(q => q.id !== id)),
  get: id => lib.all().find(q => q.id === id),
};
const sampleQuiz = () => ({ id: newId(), ...readQuiz(SAMPLE_QUIZ).quiz, title: 'Sample quiz' });
const qCount = quiz => quiz.rounds.reduce((n, r) => n + r.questions.length, 0);
const header = (title, back, ...right) => h('header', { class: 'top' }, back ? h('button', { type: 'button', class: 'icon', 'aria-label': 'Back', text: '←', onclick: back }) : h('span'), h('h2', { text: title }), h('div', { class: 'right' }, right));

// ---------- The library ----------
function libraryScreen() {
  const quizzes = lib.all();
  const file = h('input', { type: 'file', accept: '.csv,.json,.txt,text/csv,application/json,text/plain', hidden: true, onchange: async () => {
    const f = file.files[0]; if (!f) return;
    if (f.size > 2e6) return toast('That file is too big (2 MB at most).');
    importText(await f.text(), f.name);
  } });
  show(h('section', { class: 'screen wide' },
    header('Your quizzes', home),
    h('div', { class: 'grid2' },
      h('button', { type: 'button', class: 'primary', text: '+ New quiz', onclick: () => { const q = { id: newId(), title: 'My trivia night', rounds: [{ name: 'Round 1', questions: [] }] }; lib.save(q); editScreen(q.id); } }),
      h('button', { type: 'button', text: 'Try the sample quiz', onclick: () => setupScreen(sampleQuiz()) }),
      h('button', { type: 'button', text: '⬆ Upload a file', onclick: () => file.click() }),
      h('button', { type: 'button', text: '📋 Paste questions', onclick: pasteDialog })),
    file,
    h('p', { class: 'hint' }, 'Upload a CSV (from Excel or Google Sheets), a JSON quiz, or a text file. ',
      h('button', { type: 'button', class: 'link', text: 'Get the CSV template', onclick: () => download('trivia-template.csv', TEMPLATE_CSV, 'text/csv') }), ' · ',
      h('button', { type: 'button', class: 'link', text: 'File help', onclick: formatHelp })),
    quizzes.length ? h('ul', { class: 'cards' }, quizzes.map(q => h('li', {},
      h('div', { class: 'grow' }, h('b', { text: q.title }), h('small', { text: `${q.rounds.length} round${q.rounds.length === 1 ? '' : 's'} · ${qCount(q)} questions` })),
      h('button', { type: 'button', text: 'Edit', onclick: () => editScreen(q.id) }),
      h('button', { type: 'button', class: 'primary', text: 'Host', disabled: !qCount(q), onclick: () => setupScreen(q) })))) : h('p', { class: 'empty', text: 'No quizzes saved on this device yet. Start a new one, upload a file, or try the sample quiz.' })));
}
function importText(text, name) {
  const { quiz, problems } = readQuiz(text, name);
  if (!quiz) return ask("That didn't work", problems.slice(0, 6).join(' '));
  quiz.id = newId(); lib.save(quiz);
  if (problems.length) ask(`Added ${qCount(quiz)} questions`, h('div', {}, h('p', { text: `${problems.length} ${problems.length === 1 ? 'line was' : 'lines were'} skipped:` }), h('ul', { class: 'problems' }, problems.slice(0, 12).map(p => h('li', { text: p })))));
  else toast(`Added "${quiz.title}": ${qCount(quiz)} questions`);
  editScreen(quiz.id);
}
function pasteDialog() {
  const ta = h('textarea', { rows: 10, class: 'paste', placeholder: '# Round 1\nWhat is the capital of France? | Paris | Lyon | Nice | Lille\nWho painted the Mona Lisa? | Leonardo da Vinci; da Vinci\nThe Sun is a star. | True\nHow many keys does a piano have? | ~88' });
  ask('Paste your questions', h('div', {}, h('p', { class: 'hint', text: 'One question a line: the question, then the right answer, then any wrong answers, with | between them. Pasting from a spreadsheet works too.' }), ta),
    [{ label: 'Cancel', value: false }, { label: 'Add them', value: true, cls: 'primary' }]).then(ok => { if (ok && ta.value.trim()) importText(ta.value, ''); });
}
function formatHelp() {
  ask('Quiz files', h('div', { class: 'help' },
    h('p', {}, h('b', { text: 'CSV: ' }), 'one row a question, with the columns round, type, question, answer, wrong1, wrong2, wrong3, time, points, image, note. Only question and answer are needed. Type is choice, tf, text or number; leave it out and it works it out (wrong answers mean multiple choice, True or False means true or false, anything else means type the answer).'),
    h('p', {}, h('b', { text: 'Text: ' }), 'Question | right answer | wrong | wrong. A line starting with # starts a new round. Other accepted spellings go after the answer with ; between them. Put ~ before a number for a closest-number question, like ~1969.'),
    h('p', {}, h('b', { text: 'JSON: ' }), "the file you get from Export, so you can move a quiz to another device or share it with another host.")));
}

// ---------- The editor ----------
function editScreen(id) {
  const quiz = lib.get(id);
  if (!quiz) return libraryScreen();
  const save = () => lib.save(quiz), redraw = () => { save(); editScreen(id); };
  const title = h('input', { type: 'text', value: quiz.title, maxlength: 60, 'aria-label': 'Quiz name', onchange: () => { quiz.title = tidy(title.value, 60) || 'Trivia Night'; save(); } });
  const move = (list, i, d) => { const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; redraw(); };
  show(h('section', { class: 'screen wide' },
    header('Edit quiz', libraryScreen, h('button', { type: 'button', class: 'primary', text: 'Host', disabled: !qCount(quiz), onclick: () => setupScreen(quiz) })),
    h('label', { class: 'field' }, 'Quiz name', title),
    quiz.rounds.map((r, ri) => {
      const name = h('input', { type: 'text', value: r.name, maxlength: 60, 'aria-label': 'Round name', onchange: () => { r.name = tidy(name.value, 60) || `Round ${ri + 1}`; save(); } });
      return h('div', { class: 'round' },
        h('div', { class: 'roundhead' }, h('span', { class: 'num', text: ri + 1 }), name,
          h('button', { type: 'button', class: 'icon', 'aria-label': 'Move round up', text: '↑', disabled: !ri, onclick: () => move(quiz.rounds, ri, -1) }),
          h('button', { type: 'button', class: 'icon', 'aria-label': 'Move round down', text: '↓', disabled: ri === quiz.rounds.length - 1, onclick: () => move(quiz.rounds, ri, 1) }),
          h('button', { type: 'button', class: 'icon danger', 'aria-label': 'Delete round', text: '🗑', onclick: async () => { if (!r.questions.length || await confirmIt(`Delete "${r.name}"?`, `Its ${r.questions.length} questions go too.`, 'Delete')) { quiz.rounds.splice(ri, 1); redraw(); } } })),
        h('ol', { class: 'qlist' }, r.questions.map((q, qi) => h('li', {},
          h('button', { type: 'button', class: 'qbody', onclick: () => questionDialog(q).then(nq => { if (nq) { r.questions[qi] = nq; redraw(); } }) },
            h('span', { class: `badge ${q.type}`, text: { choice: 'ABC', tf: 'T/F', text: 'Type', number: '#' }[q.type] }),
            h('span', { class: 'qt', text: q.q }), h('small', { text: `✓ ${shown(q.answer)} · ${q.time}s · ${q.points} pts${q.image ? ' · 🖼' : ''}` })),
          h('div', { class: 'qtools' },
            h('button', { type: 'button', class: 'icon', 'aria-label': 'Move up', text: '↑', disabled: !qi, onclick: () => move(r.questions, qi, -1) }),
            h('button', { type: 'button', class: 'icon', 'aria-label': 'Move down', text: '↓', disabled: qi === r.questions.length - 1, onclick: () => move(r.questions, qi, 1) }),
            h('button', { type: 'button', class: 'icon danger', 'aria-label': 'Delete question', text: '✕', onclick: () => { r.questions.splice(qi, 1); redraw(); } }))))),
        h('div', { class: 'row-btns' },
          h('button', { type: 'button', text: '+ Question', disabled: r.questions.length >= LIMITS.questions, onclick: () => questionDialog(null).then(nq => { if (nq) { r.questions.push(nq); redraw(); } }) }),
          h('button', { type: 'button', text: '🎲 Add from Open Trivia DB', onclick: () => otdbDialog().then(list => { if (list?.length) { r.questions.push(...list.slice(0, LIMITS.questions - r.questions.length)); redraw(); toast(`Added ${list.length} questions`); } }) })));
    }),
    h('button', { type: 'button', text: '+ Add a round', disabled: quiz.rounds.length >= LIMITS.rounds, onclick: () => { quiz.rounds.push({ name: `Round ${quiz.rounds.length + 1}`, questions: [] }); redraw(); } }),
    h('div', { class: 'row-btns spread' },
      h('button', { type: 'button', text: 'Export JSON', onclick: () => download(`${quiz.title.replace(/[^\w -]+/g, '') || 'quiz'}.json`, quizToJSON(quiz), 'application/json') }),
      h('button', { type: 'button', text: 'Export CSV', onclick: () => download(`${quiz.title.replace(/[^\w -]+/g, '') || 'quiz'}.csv`, quizToCSV(quiz), 'text/csv') }),
      h('button', { type: 'button', text: 'Duplicate', onclick: () => { const c = { ...structuredClone(quiz), id: newId(), title: `${quiz.title} (copy)`.slice(0, 60) }; lib.save(c); editScreen(c.id); } }),
      h('button', { type: 'button', class: 'danger', text: 'Delete quiz', onclick: async () => { if (await confirmIt(`Delete "${quiz.title}"?`, 'This removes it from this device.', 'Delete')) { lib.del(id); libraryScreen(); } } }))));
}

// Add or change one question. Resolves to the new question, or null.
function questionDialog(q) {
  q = q ? structuredClone(q) : { type: 'choice', q: '', answer: '', wrong: ['', '', ''], time: 20, points: 100, image: '', note: '' };
  return new Promise(resolve => {
    const type = h('select', { 'aria-label': 'Question type' }, Object.entries(QTYPES).map(([k, l]) => h('option', { value: k, text: l, selected: k === q.type })));
    const text = h('textarea', { rows: 3, maxlength: 300, placeholder: 'The question', text: q.q });
    const ans = h('input', { type: 'text', maxlength: 200, placeholder: 'The right answer' });
    const alts = h('input', { type: 'text', maxlength: 200, placeholder: 'Other spellings that count, with commas' });
    const tf = h('div', { class: 'seg' }, ['True', 'False'].map(x => h('button', { type: 'button', text: x, class: q.answer === x ? 'on' : '', onclick: e => { tf.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } })));
    const wrongBox = h('div', { class: 'wrongs' });
    const addWrong = (v = '') => { if (wrongBox.children.length < LIMITS.options - 1) wrongBox.append(h('input', { type: 'text', maxlength: 120, placeholder: `Wrong answer ${wrongBox.children.length + 1}`, value: v })); };
    (q.type === 'choice' ? q.wrong : ['', '', '']).forEach(addWrong);
    if (q.type === 'text') { const [a, ...rest] = q.answer.split('|'); ans.value = a; alts.value = rest.join(', '); } else if (q.type !== 'tf') ans.value = q.answer;
    const time = h('select', { 'aria-label': 'Seconds' }, [10, 15, 20, 30, 45, 60, 90, 120].map(s => h('option', { value: s, text: `${s} seconds`, selected: s === q.time })));
    const pts = h('input', { type: 'number', min: 0, max: 10000, step: 10, value: q.points, 'aria-label': 'Points' });
    const img = h('input', { type: 'url', placeholder: 'https://… (optional)', value: q.image });
    const note = h('input', { type: 'text', maxlength: 200, placeholder: 'A fun fact shown with the answer (optional)', value: q.note });
    const err = h('p', { class: 'err' });
    const parts = { ans: h('label', { class: 'field' }, 'Right answer', ans), alts: h('label', { class: 'field' }, 'Also accept', alts), tf: h('div', { class: 'field' }, 'The answer', tf), wrong: h('div', { class: 'field' }, 'Wrong answers', wrongBox, h('button', { type: 'button', class: 'link', text: '+ another wrong answer', onclick: () => addWrong() })) };
    const sync = () => { const t = type.value; parts.ans.hidden = t === 'tf'; parts.alts.hidden = t !== 'text'; parts.tf.hidden = t !== 'tf'; parts.wrong.hidden = t !== 'choice'; ans.type = t === 'number' ? 'number' : 'text'; ans.inputMode = t === 'number' ? 'decimal' : 'text'; };
    type.onchange = sync; sync();
    const d = h('dialog', { class: 'dlg tall' }, h('h2', { text: q.q ? 'Edit question' : 'New question' }),
      h('label', { class: 'field' }, 'Type', type), h('label', { class: 'field' }, 'Question', text), parts.ans, parts.alts, parts.tf, parts.wrong,
      h('div', { class: 'grid2' }, h('label', { class: 'field' }, 'Time', time), h('label', { class: 'field' }, 'Points', pts)),
      h('label', { class: 'field' }, 'Picture link', img), h('label', { class: 'field' }, 'Fun fact', note), err,
      h('div', { class: 'row-btns' }, h('button', { type: 'button', text: 'Cancel', onclick: () => d.close() }),
        h('button', { type: 'button', class: 'primary', text: 'Save', onclick: () => {
          const t = type.value;
          const raw = { type: t, q: text.value, time: time.value, points: pts.value, image: img.value, note: note.value,
            answer: t === 'tf' ? tf.querySelector('.on')?.textContent ?? '' : t === 'text' ? [ans.value, ...alts.value.split(',')].map(s => s.trim()).filter(Boolean).join('|') : ans.value,
            wrong: [...wrongBox.querySelectorAll('input')].map(i => i.value) };
          if (img.value.trim() && !safeUrl(img.value)) { err.textContent = 'Picture links must start with https://'; return; }
          const out = normQuestion(raw);
          if (out.error) { err.textContent = `This question ${out.error.replace(/^"[^"]*" /, '')}.`; return; }
          done = out.q; d.close();
        } })));
    let done = null;
    d.addEventListener('close', () => { d.remove(); resolve(done); });
    document.body.append(d); d.showModal(); if (!q.q) text.focus();
  });
}

// Open Trivia DB (opentdb.com, free questions under CC BY-SA 4.0): a quick round on a topic.
const OTDB = { 9: 'General knowledge', 22: 'Geography', 23: 'History', 17: 'Science and nature', 21: 'Sport', 11: 'Film', 12: 'Music', 14: 'Television', 15: 'Video games', 10: 'Books', 27: 'Animals', 18: 'Computers', 25: 'Art', 20: 'Myths', 26: 'Famous people', 28: 'Vehicles', 31: 'Anime and manga', 32: 'Cartoons' };
function otdbDialog() {
  const cat = h('select', {}, Object.entries(OTDB).map(([k, v]) => h('option', { value: k, text: v })));
  const diff = h('select', {}, [['', 'Any difficulty'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']].map(([k, v]) => h('option', { value: k, text: v })));
  const kind = h('select', {}, [['multiple', 'Multiple choice'], ['boolean', 'True or false'], ['', 'Both']].map(([k, v]) => h('option', { value: k, text: v })));
  const n = h('select', {}, [5, 8, 10, 15, 20].map(x => h('option', { value: x, text: `${x} questions`, selected: x === 8 })));
  return ask('Questions from Open Trivia DB', h('div', {}, h('p', { class: 'hint', text: 'Free questions from opentdb.com, added to this round. You can edit them after.' }), h('div', { class: 'grid2' }, cat, diff, kind, n)),
    [{ label: 'Cancel', value: false }, { label: 'Add them', value: true, cls: 'primary' }]).then(async ok => {
    if (!ok) return null;
    const url = `https://opentdb.com/api.php?amount=${n.value}&category=${cat.value}${diff.value ? `&difficulty=${diff.value}` : ''}${kind.value ? `&type=${kind.value}` : ''}&encode=url3986`;
    try {
      const res = await (await fetch(url)).json();
      if (res.response_code === 5) { toast('Open Trivia DB asks for a short wait. Try again in a few seconds.'); return null; }
      if (res.response_code !== 0 || !res.results?.length) { toast("Open Trivia DB doesn't have that many. Try fewer or another topic."); return null; }
      const d = s => { try { return decodeURIComponent(s); } catch { return s; } };
      return res.results.map(x => normQuestion({ type: x.type === 'boolean' ? 'tf' : 'choice', q: d(x.question), answer: d(x.correct_answer), wrong: x.incorrect_answers.map(d), points: { easy: 100, medium: 150, hard: 200 }[x.difficulty] ?? 100 }).q).filter(Boolean);
    } catch { toast("Couldn't reach Open Trivia DB. Check your connection."); return null; }
  });
}

// ---------- Setting up a game ----------
function setupScreen(quiz) {
  const s = normSettings({ ...store.get('trivia-settings', {}), sponsors: store.get('trivia-sponsors', []) });
  const keep = () => { const { sponsors, ...rest } = s; store.set('trivia-settings', rest); store.set('trivia-sponsors', sponsors); };
  const code = h('input', { type: 'text', class: 'codein', maxlength: 16, placeholder: 'Random', value: store.get('trivia-code', ''), autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, 'aria-label': 'Room code',
    oninput: () => { const c = cleanCode(code.value); if (code.value !== c) code.value = c; } });
  const seg = (opts, cur, set) => { const box = h('div', { class: 'seg' }, opts.map(([v, l]) => h('button', { type: 'button', text: l, class: v === cur ? 'on' : '', onclick: e => { set(v); box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); keep(); draw(); } }))); return box; };
  const toggle = (label, key, hint) => h('label', { class: 'row' }, h('span', {}, label, hint ? h('small', { text: hint }) : null), h('input', { type: 'checkbox', checked: !!s[key], onchange: e => { s[key] = e.target.checked; keep(); draw(); } }));
  const teamBox = h('div'), sponsorBox = h('div');
  const draw = () => {
    put(teamBox, ...(s.teams ? [
      h('div', { class: 'teamnames' }, s.teamNames.map((n, i) => h('input', { type: 'text', maxlength: 24, value: n, class: `tn t${i}`, 'aria-label': `Team ${i + 1} name`, onchange: e => { s.teamNames[i] = e.target.value; Object.assign(s, normSettings(s)); keep(); } }))),
      toggle('Players pick their own team', 'teamPick', 'Off: you put them on teams in the lobby'),
      h('div', { class: 'field' }, 'Team score', seg([['sum', 'Add up'], ['avg', 'Average']], s.teamScore, v => { s.teamScore = v; })),
      h('p', { class: 'hint', text: s.teamScore === 'avg' ? "Each team's score is its players' average, fair when teams are different sizes." : "Each team's score is all its players' points added up." })] : []));
    put(sponsorBox, 
      s.sponsors.length ? h('ul', { class: 'cards' }, s.sponsors.map((sp, i) => h('li', {},
        sp.image ? h('img', { src: sp.image, alt: '', class: 'thumb', referrerpolicy: 'no-referrer' }) : h('span', { class: 'thumb', text: sp.video ? '🎬' : '📣' }),
        h('div', { class: 'grow' }, h('b', { text: sp.name || 'Sponsor' }), h('small', { text: `${sp.seconds}s${sp.link ? ' · link' : ''}${sp.video ? ' · video' : ''}` })),
        h('button', { type: 'button', text: 'Edit', onclick: () => sponsorDialog(sp).then(x => { if (x) { s.sponsors[i] = x; keep(); draw(); } }) }),
        h('button', { type: 'button', class: 'icon danger', 'aria-label': 'Remove sponsor', text: '✕', onclick: () => { s.sponsors.splice(i, 1); keep(); draw(); } })))) : h('p', { class: 'hint', text: 'No sponsors yet. Add the ads and links you want shown while people wait.' }),
      h('button', { type: 'button', text: '+ Add a sponsor', disabled: s.sponsors.length >= LIMITS.sponsors, onclick: () => sponsorDialog(null).then(x => { if (x) { s.sponsors.push(x); keep(); draw(); } }) }),
      s.sponsors.length ? h('div', { class: 'field' }, 'Play them', h('div', { class: 'checks' }, [['lobby', 'In the lobby'], ['intro', 'Before each round'], ['roundEnd', 'After each round'], ['reveal', 'With each answer']].map(([k, l]) =>
        h('label', {}, h('input', { type: 'checkbox', checked: !!s.sponsorsIn[k], onchange: e => { s.sponsorsIn[k] = e.target.checked; keep(); } }), l)))) : null,
      s.sponsors.length ? h('button', { type: 'button', class: 'link', text: 'Preview the sponsor reel', onclick: () => ask('Sponsor reel', sponsorReel(s.sponsors, true)) }) : null);
  };
  draw();
  const err = h('p', { class: 'err' });
  const go = h('button', { type: 'button', class: 'primary big', text: 'Open the room', onclick: async () => {
    const c = code.value ? cleanCode(code.value) : '';
    if (c && c.length < 3) { err.textContent = 'Room codes need at least 3 letters or numbers.'; return; }
    store.set('trivia-code', c); keep();
    go.disabled = true; go.textContent = 'Opening…'; err.textContent = '';
    try { await startHosting(structuredClone({ title: quiz.title, rounds: quiz.rounds }), s, c || null); }
    catch (e) { err.textContent = e.message; go.disabled = false; go.textContent = 'Open the room'; }
  } });
  show(h('section', { class: 'screen wide' },
    header(quiz.title, () => (lib.get(quiz.id) ? editScreen(quiz.id) : libraryScreen())),
    h('p', { class: 'hint center', text: `${quiz.rounds.length} rounds · ${qCount(quiz)} questions` }),
    h('h3', { text: 'Room code' }),
    h('label', { class: 'field' }, 'Pick a code people type to join, up to 16 letters or numbers, or leave it blank for a random one.', code),
    h('h3', { text: 'Players' }),
    h('div', { class: 'field' }, 'Teams', seg([[0, 'Everyone for themselves'], [2, '2'], [3, '3'], [4, '4'], [6, '6'], [8, '8']], s.teams, v => { Object.assign(s, normSettings({ ...s, teams: v })); })),
    teamBox,
    h('h3', { text: 'Scoring' }),
    toggle('Speed bonus', 'speed', 'Faster right answers score more (up to double)'),
    toggle('Jokers', 'jokers', 'Each player can double their points for one round'),
    toggle('Run itself', 'auto', 'Moves on to the next question by itself after each answer'),
    h('h3', { text: 'Sponsors' }), sponsorBox,
    err, go));
}
function sponsorDialog(sp) {
  sp = sp ? { ...sp } : { name: '', text: '', image: '', video: '', link: '', cta: '', seconds: 10 };
  return new Promise(resolve => {
    const f = {
      name: h('input', { type: 'text', maxlength: 40, value: sp.name, placeholder: "Sponsor's name" }),
      text: h('textarea', { rows: 3, maxlength: 240, text: sp.text, placeholder: 'A line or two, like "2-for-1 wings all night at the bar"' }),
      image: h('input', { type: 'url', value: sp.image, placeholder: 'https://… a picture or logo' }),
      video: h('input', { type: 'url', value: sp.video, placeholder: 'https://… an .mp4 video (plays muted)' }),
      link: h('input', { type: 'url', value: sp.link, placeholder: 'https://… where the button goes' }),
      cta: h('input', { type: 'text', maxlength: 24, value: sp.cta, placeholder: 'Find out more' }),
      seconds: h('select', {}, [5, 8, 10, 15, 20, 30, 45, 60].map(x => h('option', { value: x, text: `${x} seconds`, selected: x === sp.seconds }))),
    };
    const err = h('p', { class: 'err' });
    let done = null;
    const d = h('dialog', { class: 'dlg tall' }, h('h2', { text: sp.name ? 'Edit sponsor' : 'New sponsor' }),
      h('label', { class: 'field' }, 'Name', f.name), h('label', { class: 'field' }, 'Message', f.text), h('label', { class: 'field' }, 'Picture link', f.image),
      h('label', { class: 'field' }, 'Video link', f.video), h('label', { class: 'field' }, 'Button link', f.link), h('div', { class: 'grid2' }, h('label', { class: 'field' }, 'Button words', f.cta), h('label', { class: 'field' }, 'Show for', f.seconds)), err,
      h('div', { class: 'row-btns' }, h('button', { type: 'button', text: 'Cancel', onclick: () => d.close() }), h('button', { type: 'button', class: 'primary', text: 'Save', onclick: () => {
        for (const k of ['image', 'video', 'link']) if (f[k].value.trim() && !safeUrl(f[k].value)) { err.textContent = 'Links must start with https://'; return; }
        const x = normSponsor(Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])));
        if (!x) { err.textContent = 'Give it a name, a message, a picture or a video.'; return; }
        done = x; d.close();
      } })));
    d.addEventListener('close', () => { d.remove(); resolve(done); });
    document.body.append(d); d.showModal();
  });
}
