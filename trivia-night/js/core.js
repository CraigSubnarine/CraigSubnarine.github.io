// Trivia Night: the shared basics. Random numbers, tidying what people type, a family filter for names, and
// forgiving answer matching for typed answers. Pure, no DOM; tools/check.js loads it too.
const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
function shuffle(a, rnd = rand) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const newId = () => Array.from({ length: 12 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(rand() * 32)]).join('');

// One line, trimmed, at most max characters.
const tidy = (text, max = 80) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// Several lines kept (sponsor text), trimmed.
const tidyLines = (text, max = 300) => String(text ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

// The family filter for player and team names: swear words become stars. Whole words only, so 'assist' stays.
const SWEARS = ['fuck', 'shit', 'bitch', 'bastard', 'asshole', 'arsehole', 'cunt', 'dick', 'cock', 'pussy', 'whore', 'slut', 'piss', 'wank', 'twat', 'bollocks', 'motherfucker', 'bullshit', 'tits', 'porn', 'ass', 'arse',
  'nigger', 'nigga', 'faggot', 'fag', 'retard', 'chink', 'spic', 'kike'];
const clean = text => SWEARS.reduce((t, w) => t.replace(new RegExp(`\\b${w}(s|es|ing|ed|er|ers|y|head|heads)?\\b`, 'gi'), m => '*'.repeat(m.length)), String(text));

// Forgiving matching: case, accents, punctuation and "the/a/an" don't matter, and a small typo is fine.
const norm = t => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and').replace(/\b(the|a|an)\b/g, '').replace(/[^a-z0-9]/g, '');
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// answer can list other accepted forms after a |, e.g. 'Usain Bolt|Bolt'. Numbers must match exactly.
function sameAnswer(guess, answer) {
  const g = norm(guess);
  if (!g) return false;
  return String(answer).split('|').some(a => {
    const n = norm(a);
    if (!n) return false;
    if (n === g) return true;
    if (/\d/.test(n) || /\d/.test(g)) return false;
    return n.length >= 5 && editDistance(n, g) <= (n.length >= 9 ? 2 : 1);
  });
}
const shown = answer => String(answer).split('|')[0]; // how an answer is written on screen
// Only plain https links and pictures, so nothing in a quiz file can run code or point at odd schemes.
function safeUrl(u) {
  u = String(u ?? '').trim();
  if (!u) return '';
  try { const x = new URL(u); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; }
}

