// Trivia Night: the quiz (rounds of questions), reading and writing quiz files, and the rules of a game.
// Pure, no DOM; tools/check.js loads it too. The host's browser keeps the game; everyone else gets publicView().
const QTYPES = { choice: 'Multiple choice', tf: 'True or false', text: 'Type the answer', number: 'Closest number' };
const LIMITS = { rounds: 30, questions: 100, options: 6, players: 80, teams: 12, sponsors: 30 };
const clamp = (x, lo, hi, d) => { x = Math.round(Number(x)); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
const isNum = s => /^\s*-?\d+(\.\d+)?\s*$/.test(String(s).replace(/,/g, ''));
const num = s => Number(String(s).replace(/,/g, ''));

// ---------- The quiz ----------
// A question: { type, q, answer, wrong: [], time, points, image, note }. answer for 'text' may list other accepted
// forms after a |; for 'tf' it's 'True' or 'False'; for 'number' a number (closest answer wins).
function normQuestion(raw, defaults = {}) {
  if (!raw || typeof raw !== 'object') return { error: 'not a question' };
  const q = tidy(raw.q ?? raw.question ?? raw.text, 300);
  let answer = tidy(raw.answer ?? raw.correct ?? raw.a, 200);
  let wrong = (Array.isArray(raw.wrong) ? raw.wrong : Array.isArray(raw.incorrect) ? raw.incorrect : []).map(w => tidy(w, 120)).filter(Boolean);
  let type = String(raw.type ?? '').toLowerCase().trim();
  type = { mc: 'choice', multiple: 'choice', 'multiple choice': 'choice', boolean: 'tf', 'true/false': 'tf', truefalse: 'tf', typed: 'text', open: 'text', closest: 'number', numeric: 'number' }[type] ?? type;
  if (!q) return { error: 'has no question' };
  if (!answer) return { error: `"${q.slice(0, 40)}" has no answer` };
  if (answer.startsWith('~') && isNum(answer.slice(1))) { type = 'number'; answer = answer.slice(1).trim(); }
  if (!QTYPES[type]) type = wrong.length ? 'choice' : /^(true|false)$/i.test(answer) ? 'tf' : 'text';
  if (type === 'tf') {
    if (!/^(true|false|t|f|yes|no)$/i.test(answer)) return { error: `"${q.slice(0, 40)}" is true or false, but its answer is "${answer}"` };
    answer = /^(true|t|yes)$/i.test(answer) ? 'True' : 'False'; wrong = [];
  }
  if (type === 'number') {
    if (!isNum(answer)) return { error: `"${q.slice(0, 40)}" needs a number for its answer` };
    answer = String(num(answer)); wrong = [];
  }
  if (type === 'choice') {
    answer = answer.split('|')[0];
    const seen = new Set([norm(answer)]);
    wrong = wrong.filter(w => { const n = norm(w) || w; if (seen.has(n)) return false; seen.add(n); return true; }).slice(0, LIMITS.options - 1);
    if (!wrong.length) return { error: `"${q.slice(0, 40)}" is multiple choice but has no wrong answers` };
  }
  if (type === 'text') wrong = [];
  return { q: { type, q, answer, wrong, time: clamp(raw.time ?? raw.seconds, 5, 300, defaults.time ?? 20), points: clamp(raw.points, 0, 10000, defaults.points ?? 100), image: safeUrl(raw.image ?? raw.img), note: tidy(raw.note ?? raw.fact, 200) } };
}
function normQuiz(raw) {
  const problems = [], rounds = [];
  if (Array.isArray(raw)) raw = { rounds: groupRounds(raw) };
  if (!raw || typeof raw !== 'object') return { quiz: null, problems: ['That file has no quiz in it.'] };
  for (const [i, r] of (Array.isArray(raw.rounds) ? raw.rounds : []).slice(0, LIMITS.rounds).entries()) {
    const questions = [];
    for (const rq of (Array.isArray(r?.questions) ? r.questions : []).slice(0, LIMITS.questions)) {
      const { q, error } = normQuestion(rq);
      if (q) questions.push(q); else problems.push(`Round ${i + 1}: ${error}.`);
    }
    if (questions.length) rounds.push({ name: tidy(r.name, 60) || `Round ${rounds.length + 1}`, questions });
  }
  if (!rounds.length && !problems.length) problems.push('No questions found.');
  return { quiz: rounds.length ? { title: tidy(raw.title, 60) || 'Trivia Night', rounds } : null, problems };
}
// Flat question lists (CSV rows, JSON arrays) with an optional "round" on each.
function groupRounds(list) {
  const rounds = [], by = new Map();
  for (const item of list) {
    const name = tidy(item?.round, 60) || 'Round 1';
    if (!by.has(name)) { by.set(name, { name, questions: [] }); rounds.push(by.get(name)); }
    by.get(name).questions.push(item);
  }
  return rounds;
}

// ---------- Reading quiz files ----------
// CSV (with or without a header row; commas, semicolons or tabs), JSON (our export, or a list of questions), or
// plain lines: "Question | right answer | wrong | wrong", with "# Round name" lines between rounds.
function parseCSV(text) {
  const first = text.split('\n')[0];
  const sep = [',', ';', '\t'].map(s => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}
const HEAD = { round: 'round', category: 'round', question: 'q', q: 'q', answer: 'answer', correct: 'answer', 'correct answer': 'answer', right: 'answer', type: 'type', time: 'time', seconds: 'time', timer: 'time', points: 'points', score: 'points', image: 'image', 'image url': 'image', picture: 'image', note: 'note', fact: 'note' };
function rowsToQuestions(rows) {
  if (!rows.length) return [];
  const h = rows[0].map(c => c.trim().toLowerCase());
  const hasHead = h.some(c => c === 'question' || c === 'q') && h.some(c => HEAD[c] === 'answer');
  if (!hasHead) return rows.map(r => ({ q: r[0], answer: r[1], wrong: r.slice(2) }));
  const cols = h.map(c => HEAD[c] ?? (/^(wrong|incorrect|option|other|choice)/.test(c) ? 'wrong' : null));
  return rows.slice(1).map(r => {
    const o = { wrong: [] };
    cols.forEach((k, i) => { const v = (r[i] ?? '').trim(); if (!k || !v) return; if (k === 'wrong') o.wrong.push(v); else o[k] = v; });
    return o;
  });
}
function parseLines(text) {
  const rounds = []; let cur = null;
  for (let line of text.split('\n')) {
    line = line.trim();
    if (!line) continue;
    const head = line.match(/^(?:#+\s*|round\s*\d*\s*[:\-.]\s*)(.*)$/i);
    if (head && !line.includes('|')) { cur = { name: head[1].trim(), questions: [] }; rounds.push(cur); continue; }
    if (!line.includes('|')) continue;
    const [q, a, ...wrong] = line.split('|').map(s => s.trim());
    if (!cur) { cur = { name: 'Round 1', questions: [] }; rounds.push(cur); }
    cur.questions.push({ q, answer: (a ?? '').split(/\s*;\s*/).join('|'), wrong: wrong.filter(Boolean) });
  }
  return { rounds };
}
// Returns { quiz, problems }. name: the file name, if any (for the title).
function readQuiz(text, name = '') {
  text = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!text) return { quiz: null, problems: ['That file is empty.'] };
  let raw;
  if (/^[[{]/.test(text)) { try { raw = JSON.parse(text); } catch { return { quiz: null, problems: ["That JSON file couldn't be read. Check its brackets and commas."] }; } }
  else if (/\.csv$/i.test(name) || !text.split('\n').some(l => l.includes('|'))) raw = { rounds: groupRounds(rowsToQuestions(parseCSV(text))) };
  else raw = parseLines(text);
  const out = normQuiz(raw);
  if (out.quiz && !raw.title && name) out.quiz.title = tidy(name.replace(/\.[a-z]+$/i, '').replace(/[_-]+/g, ' '), 60) || out.quiz.title;
  return out;
}
const csvCell = v => /[",\n]/.test(v = String(v ?? '')) ? `"${v.replace(/"/g, '""')}"` : v;
function quizToCSV(quiz) {
  const lines = [['round', 'type', 'question', 'answer', 'wrong1', 'wrong2', 'wrong3', 'wrong4', 'wrong5', 'time', 'points', 'image', 'note']];
  for (const r of quiz.rounds) for (const q of r.questions) lines.push([r.name, q.type, q.q, q.answer, ...[0, 1, 2, 3, 4].map(i => q.wrong[i] ?? ''), q.time, q.points, q.image, q.note]);
  return lines.map(l => l.map(csvCell).join(',')).join('\n') + '\n';
}
const quizToJSON = quiz => JSON.stringify({ title: quiz.title, rounds: quiz.rounds }, null, 1);
const TEMPLATE_CSV = `round,type,question,answer,wrong1,wrong2,wrong3,time,points,image,note
General,choice,What is the largest ocean on Earth?,Pacific,Atlantic,Indian,Arctic,20,100,,
General,tf,An octopus has three hearts.,True,,,,15,100,,
General,text,Which planet is known as the Red Planet?,Mars,,,,20,100,,
General,number,In what year did people first land on the Moon?,1969,,,,20,100,,Closest answer wins
Music,choice,How many strings does a standard guitar have?,6,4,5,7,20,100,,
`;

// ---------- Sponsors ----------
// An ad the organiser adds to the pool: { name, text, image, video, link, seconds }. Pictures, videos and links must
// be https. They rotate on the big screen and on phones while people wait.
function normSponsor(raw) {
  const s = { name: tidy(raw?.name, 40), text: tidyLines(raw?.text, 240), image: safeUrl(raw?.image), video: safeUrl(raw?.video), link: safeUrl(raw?.link), cta: tidy(raw?.cta, 24), seconds: clamp(raw?.seconds, 4, 60, 10) };
  return s.name || s.text || s.image || s.video ? s : null;
}

// ---------- A game ----------
const DEFAULT_SETTINGS = { teams: 0, teamNames: [], teamPick: true, teamScore: 'sum', speed: true, jokers: true, auto: false, autoGap: 8, sponsorsIn: { lobby: true, intro: true, roundEnd: true, reveal: false }, sponsors: [] };
const TEAM_NAMES = ['Red', 'Blue', 'Green', 'Gold', 'Purple', 'Orange', 'Teal', 'Pink', 'Silver', 'Lime', 'Navy', 'Coral'];
function normSettings(s = {}) {
  const out = { ...DEFAULT_SETTINGS, ...s, sponsorsIn: { ...DEFAULT_SETTINGS.sponsorsIn, ...(s.sponsorsIn || {}) } };
  out.teams = clamp(out.teams, 0, LIMITS.teams, 0); if (out.teams === 1) out.teams = 2;
  out.teamNames = Array.from({ length: out.teams }, (_, i) => clean(tidy(out.teamNames?.[i], 24)) || `Team ${TEAM_NAMES[i]}`);
  out.teamScore = out.teamScore === 'avg' ? 'avg' : 'sum';
  out.autoGap = clamp(out.autoGap, 3, 60, 8);
  out.sponsors = (Array.isArray(out.sponsors) ? out.sponsors : []).map(normSponsor).filter(Boolean).slice(0, LIMITS.sponsors);
  for (const k of ['teamPick', 'speed', 'jokers', 'auto']) out[k] = !!out[k];
  return out;
}
function newGame(quiz, settings, rnd = rand) {
  const g = { v: 1, quiz, settings: normSettings(settings), players: {}, phase: 'lobby', r: 0, qi: 0, deadline: 0, left: null, answers: {}, history: [], adjust: {}, jokers: {}, kicked: [], autoAt: 0, seq: 0, ad: false };
  // The options of every question, shuffled once: layout[r][qi] = { options, correct }.
  g.layout = quiz.rounds.map(r => r.questions.map(q => {
    if (q.type === 'tf') return { options: ['True', 'False'], correct: q.answer === 'True' ? 0 : 1 };
    if (q.type !== 'choice') return { options: [], correct: -1 };
    const opts = shuffle([q.answer, ...q.wrong], rnd);
    return { options: opts, correct: opts.indexOf(q.answer) };
  }));
  return g;
}
const curQ = g => g.quiz.rounds[g.r]?.questions[g.qi];
const curKey = g => `${g.r}.${g.qi}`;
const here = g => Object.entries(g.players).filter(([, p]) => p.on);

// A player joins or comes back. Returns null, or the reason they can't.
function join(g, id, name) {
  if (g.kicked.includes(id)) return 'The host removed you from this game.';
  name = clean(tidy(name, 20)) || 'Player';
  const p = g.players[id];
  if (p) { p.on = true; return null; }
  if (Object.keys(g.players).length >= LIMITS.players) return 'This game is full.';
  const taken = new Set(Object.values(g.players).map(x => x.name.toLowerCase()));
  let n = name, k = 2;
  while (taken.has(n.toLowerCase())) n = `${name.slice(0, 17)} ${k++}`;
  g.players[id] = { name: n, team: g.settings.teams ? smallestTeam(g) : -1, on: true, at: Object.keys(g.players).length };
  return null;
}
function smallestTeam(g) {
  const n = Array(g.settings.teams).fill(0);
  for (const p of Object.values(g.players)) if (p.team >= 0 && p.team < n.length) n[p.team]++;
  return n.indexOf(Math.min(...n));
}
function setTeam(g, id, team, byHost = false) {
  const p = g.players[id];
  if (!p || !g.settings.teams || (!byHost && !g.settings.teamPick)) return false;
  team = Math.floor(team);
  if (!(team >= 0 && team < g.settings.teams)) return false;
  p.team = team; return true;
}
function shuffleTeams(g, rnd = rand) {
  const ids = shuffle(Object.keys(g.players), rnd);
  ids.forEach((id, i) => { g.players[id].team = i % g.settings.teams; });
}
function kick(g, id) {
  if (!g.players[id]) return false;
  delete g.players[id]; delete g.answers[id]; delete g.jokers[id]; delete g.adjust[id];
  for (const h of g.history) delete h.answers[id];
  g.kicked.push(id); return true;
}
// Teams changed in the lobby (count or names): keep everyone on a team that exists.
function applySettings(g, s) {
  g.settings = normSettings({ ...g.settings, ...s });
  for (const id of Object.keys(g.players)) {
    const p = g.players[id];
    if (!g.settings.teams) p.team = -1;
    else if (!(p.team >= 0 && p.team < g.settings.teams)) p.team = smallestTeam(g);
  }
}

// ---------- The flow: lobby -> intro (a round's title) -> question -> reveal -> ... -> roundEnd -> ... -> final ----------
function start(g) { if (g.phase !== 'lobby' || !Object.keys(g.players).length) return false; g.phase = 'intro'; g.r = 0; g.qi = 0; g.seq++; return true; }
function beginQuestion(g, now) {
  const q = curQ(g);
  g.phase = 'question'; g.answers = {}; g.left = null; g.deadline = now + q.time * 1000; g.seq++;
}
// A player's answer: an option number (choice, tf), text, or a number. Returns true if it counted.
function answer(g, id, key, a, now) {
  const q = curQ(g), p = g.players[id];
  if (!p || g.phase !== 'question' || key !== curKey(g) || g.left !== null || g.answers[id] || now > g.deadline + 750) return false;
  if (q.type === 'choice' || q.type === 'tf') { a = Number(a); if (!Number.isInteger(a) || a < 0 || a >= g.layout[g.r][g.qi].options.length) return false; }
  else if (q.type === 'text') { a = tidy(a, 80); if (!a) return false; }
  else { a = num(a); if (!Number.isFinite(a) || Math.abs(a) > 1e12) return false; }
  g.answers[id] = { a, t: Math.max(0, Math.min(q.time * 1000, now - (g.deadline - q.time * 1000))) };
  return true;
}
const allIn = g => { const on = here(g); return on.length > 0 && on.every(([id]) => g.answers[id]); };
function reveal(g, now) {
  if (g.phase !== 'question') return false;
  g.history = g.history.filter(h => h.key !== curKey(g));
  g.history.push({ key: curKey(g), r: g.r, qi: g.qi, answers: g.answers, accepted: [] });
  g.phase = 'reveal'; g.left = null; g.seq++;
  g.autoAt = g.settings.auto ? now + g.settings.autoGap * 1000 : 0;
  return true;
}
// The host counts another typed answer as right (or takes that back).
function accept(g, text, on = true) {
  const h = g.history.find(x => x.key === curKey(g)), q = curQ(g);
  if (!h || q.type !== 'text' || g.phase !== 'reveal') return false;
  const n = norm(text);
  h.accepted = h.accepted.filter(x => norm(x) !== n);
  if (on) h.accepted.push(tidy(text, 80));
  g.seq++; return true;
}
function next(g, now) {
  const round = g.quiz.rounds[g.r];
  g.ad = false;
  if (g.phase === 'intro') beginQuestion(g, now);
  else if (g.phase === 'question') { skip(g, now); return true; }
  else if (g.phase === 'reveal') { if (g.qi + 1 < round.questions.length) { g.qi++; beginQuestion(g, now); } else { g.phase = 'roundEnd'; g.seq++; } }
  else if (g.phase === 'roundEnd') { if (g.r + 1 < g.quiz.rounds.length) { g.r++; g.qi = 0; g.phase = 'intro'; g.seq++; } else { g.phase = 'final'; g.seq++; } }
  else return false;
  return true;
}
// Skip a question: nobody scores on it, and the game moves on.
function skip(g, now) {
  if (g.phase !== 'question') return false;
  g.history = g.history.filter(h => h.key !== curKey(g));
  g.history.push({ key: curKey(g), r: g.r, qi: g.qi, answers: {}, accepted: [], skipped: true });
  g.phase = 'reveal'; g.left = null;
  return next(g, now);
}
function pause(g, now) {
  if (g.phase !== 'question') return false;
  if (g.left === null) g.left = Math.max(0, g.deadline - now); else { g.deadline = now + g.left; g.left = null; }
  g.seq++; return true;
}
function addTime(g, s, now) {
  if (g.phase !== 'question') return false;
  if (g.left !== null) g.left += s * 1000; else g.deadline = Math.max(g.deadline, now) + s * 1000;
  g.seq++; return true;
}
// A joker doubles a player's points for one round. Play it before the round's first question.
function playJoker(g, id, r) {
  if (!g.settings.jokers || !g.players[id] || g.jokers[id] !== undefined || g.phase !== 'intro' || r !== g.r) return false;
  g.jokers[id] = r; g.seq++; return true;
}
// Called every half second by the host: the timer runs out, or (with auto on) the next question comes up.
function tick(g, now) {
  if (g.phase === 'question' && g.left === null && (now >= g.deadline || allIn(g))) return reveal(g, now);
  if (g.settings.auto && g.autoAt && now >= g.autoAt && (g.phase === 'reveal')) { g.autoAt = 0; return next(g, now); }
  return false;
}
function adjust(g, id, pts) { if (!g.players[id]) return false; g.adjust[id] = (g.adjust[id] || 0) + Math.round(pts); g.seq++; return true; }
function playAgain(g) {
  Object.assign(g, { phase: 'lobby', r: 0, qi: 0, answers: {}, history: [], adjust: {}, jokers: {}, left: null, autoAt: 0, ad: false });
  for (const [id, p] of Object.entries(g.players)) if (!p.on) delete g.players[id];
  g.seq++;
}

// ---------- Scores ----------
// Points for one question: { id: points } (before jokers), and which answers were right.
function questionPoints(g, h) {
  const q = g.quiz.rounds[h.r].questions[h.qi], lay = g.layout[h.r][h.qi], pts = {}, right = {};
  if (h.skipped) return { pts, right };
  const entries = Object.entries(h.answers).filter(([id]) => g.players[id]);
  let best = Infinity;
  if (q.type === 'number') for (const [, x] of entries) best = Math.min(best, Math.abs(x.a - num(q.answer)));
  for (const [id, x] of entries) {
    let ok;
    if (q.type === 'choice' || q.type === 'tf') ok = x.a === lay.correct;
    else if (q.type === 'text') ok = sameAnswer(x.a, q.answer) || h.accepted.some(a => norm(a) === norm(x.a));
    else ok = Math.abs(x.a - num(q.answer)) === best;
    right[id] = ok;
    if (!ok) { pts[id] = 0; continue; }
    const speed = g.settings.speed && q.type !== 'number' ? 1 - 0.5 * x.t / (q.time * 1000) : 1;
    pts[id] = Math.round(q.points * speed);
  }
  return { pts, right };
}
// Everyone's totals and round scores, jokers and host adjustments included.
function tally(g) {
  const total = {}, round = g.quiz.rounds.map(() => ({}));
  for (const id of Object.keys(g.players)) { total[id] = g.adjust[id] || 0; round.forEach(r => { r[id] = 0; }); }
  for (const h of g.history) {
    const { pts } = questionPoints(g, h);
    for (const [id, p] of Object.entries(pts)) {
      if (!(id in total)) continue;
      const x = p * (g.jokers[id] === h.r ? 2 : 1);
      total[id] += x; round[h.r][id] += x;
    }
  }
  return { total, round };
}
// Teams: the sum of their players' points, or the average (fair when teams are different sizes).
function teamTally(g, scores) {
  if (!g.settings.teams) return [];
  return g.settings.teamNames.map((name, t) => {
    const ids = Object.keys(g.players).filter(id => g.players[id].team === t);
    const sum = ids.reduce((s, id) => s + (scores[id] || 0), 0);
    return { t, name, n: ids.length, score: g.settings.teamScore === 'avg' ? (ids.length ? Math.round(sum / ids.length) : 0) : sum };
  });
}
// Sorted, with places (ties share a place).
function ranked(list) {
  const out = [...list].sort((a, b) => b.score - a.score || String(a.name).localeCompare(b.name));
  out.forEach((x, i) => { x.place = i && out[i - 1].score === x.score ? out[i - 1].place : i + 1; });
  return out;
}

// ---------- What everyone sees ----------
// Everything a player or the big screen may know. The right answer is only in it once the question is revealed.
function publicView(g, now) {
  const { total, round } = tally(g), q = curQ(g), lay = g.layout[g.r]?.[g.qi], ph = g.phase;
  const players = Object.entries(g.players).map(([id, p]) => ({ id, name: p.name, team: p.team, on: p.on, score: total[id], rs: round[g.r]?.[id] ?? 0, joker: g.jokers[id] ?? null, in: ph === 'question' && !!g.answers[id] }));
  const v = {
    phase: ph, seq: g.seq, now, title: g.quiz.title, r: g.r, rounds: g.quiz.rounds.length, roundName: g.quiz.rounds[g.r]?.name,
    qi: g.qi, qn: g.quiz.rounds[g.r]?.questions.length, key: curKey(g),
    settings: { teams: g.settings.teams, teamNames: g.settings.teamNames, teamPick: g.settings.teamPick, teamScore: g.settings.teamScore, jokers: g.settings.jokers, speed: g.settings.speed, sponsorsIn: g.settings.sponsorsIn },
    sponsors: g.settings.sponsors, ad: g.ad,
    players, teams: ranked(teamTally(g, total)), roundTeams: ph === 'roundEnd' || ph === 'final' ? ranked(teamTally(g, round[g.r])) : [],
  };
  if (ph === 'intro') v.introCount = g.quiz.rounds[g.r].questions.length;
  if ((ph === 'question' || ph === 'reveal') && q) {
    v.q = { type: q.type, q: q.q, image: q.image, options: lay.options, time: q.time, points: q.points };
    v.deadline = g.deadline; v.left = g.left;
    v.answered = players.filter(p => p.in).length; v.count = here(g).length;
  }
  if (ph === 'reveal' && q) {
    const h = g.history.find(x => x.key === curKey(g));
    const { pts, right } = questionPoints(g, h);
    v.q.answer = q.type === 'choice' || q.type === 'tf' ? lay.correct : shown(q.answer);
    v.q.note = q.note; v.q.accepted = h.accepted;
    v.pts = Object.fromEntries(Object.entries(pts).map(([id, p]) => [id, p * (g.jokers[id] === g.r ? 2 : 1)]));
    v.right = right; v.answered = Object.keys(h.answers).length;
    if (q.type === 'choice' || q.type === 'tf') { v.counts = lay.options.map(() => 0); for (const x of Object.values(h.answers)) v.counts[x.a]++; }
    // What people typed (names left out), so the host can count a near miss and everyone can laugh at the guesses.
    if (q.type === 'text' || q.type === 'number') {
      const groups = new Map();
      for (const [id, x] of Object.entries(h.answers)) {
        const k = q.type === 'text' ? norm(x.a) || x.a : String(x.a);
        const e = groups.get(k) ?? { text: q.type === 'text' ? clean(x.a) : String(x.a), n: 0, ok: !!right[id] };
        e.n++; groups.set(k, e);
      }
      v.guesses = [...groups.values()].sort((a, b) => b.ok - a.ok || b.n - a.n).slice(0, 30);
      if (q.type === 'number') v.guesses.sort((a, b) => Math.abs(num(a.text) - num(q.answer)) - Math.abs(num(b.text) - num(q.answer)));
    }
  }
  return v;
}
// Results as text to paste into a group chat.
function resultsText(g) {
  const { total } = tally(g), lines = [`🏆 ${g.quiz.title}: final scores`];
  const teams = ranked(teamTally(g, total));
  const medal = p => ['🥇', '🥈', '🥉'][p - 1] ?? `${p}.`;
  if (teams.length) { lines.push('', 'Teams'); for (const t of teams) lines.push(`${medal(t.place)} ${t.name}: ${t.score}`); lines.push('', 'Players'); }
  for (const p of ranked(Object.entries(g.players).map(([id, p]) => ({ name: p.name, score: total[id] })))) lines.push(`${medal(p.place)} ${p.name}: ${p.score}`);
  return lines.join('\n');
}
function resultsCSV(g) {
  const { total, round } = tally(g);
  const head = ['place', 'player', ...(g.settings.teams ? ['team'] : []), ...g.quiz.rounds.map(r => r.name), 'total'];
  const rows = ranked(Object.entries(g.players).map(([id, p]) => ({ id, name: p.name, score: total[id] }))).map(x => [x.place, x.name, ...(g.settings.teams ? [g.settings.teamNames[g.players[x.id].team] ?? ''] : []), ...round.map(r => r[x.id] ?? 0), x.score]);
  return [head, ...rows].map(l => l.map(csvCell).join(',')).join('\n') + '\n';
}
