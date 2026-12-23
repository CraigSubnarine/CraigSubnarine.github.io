// Trivia Night: small helpers for the screens. Everything people type goes in with textContent, never as HTML.
const $ = id => document.getElementById(id);
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
// Like replaceChildren, but leaves out null and false (optional parts of a screen).
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false));
const show = (...kids) => { const app = $('app'); put(app, ...kids); app.scrollTop = 0; window.scrollTo(0, 0); };
const store = {
  // (?net=local: each tab is its own player, so what a player keeps lives in the tab.)
  tab: k => localNet && /^trivia-(playing|mine)/.test(k) ? sessionStorage : localStorage,
  get(k, d) { try { return JSON.parse(store.tab(k).getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { store.tab(k).setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { store.tab(k).removeItem(k); } catch {} },
};
function toast(text, ms = 2600) {
  const t = h('div', { class: 'toast', role: 'status', text });
  document.body.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}
// A small dialog. buttons: [{ label, value, cls }]. Resolves to the value pressed (or null when closed).
function ask(title, body, buttons = [{ label: 'OK', value: true, cls: 'primary' }]) {
  return new Promise(resolve => {
    const d = h('dialog', { class: 'dlg' }, h('h2', { text: title }), body ? (body instanceof Node ? body : h('p', { text: body })) : null,
      h('div', { class: 'row-btns' }, buttons.map(b => h('button', { type: 'button', class: b.cls ?? '', text: b.label, onclick: () => { d.close(); resolve(b.value); } }))));
    d.addEventListener('close', () => { setTimeout(() => d.remove(), 50); resolve(null); });
    document.body.append(d); d.showModal();
  });
}
const confirmIt = (title, body, yes = 'Yes') => ask(title, body, [{ label: 'Cancel', value: false }, { label: yes, value: true, cls: 'danger' }]);
function download(name, text, type = 'text/plain') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
async function copyText(text, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(what); return true; }
  catch { await ask('Copy this', h('textarea', { class: 'copybox', readonly: true, rows: 6, text })); return false; }
}
// Share with the phone's share sheet (WhatsApp, Discord...), or copy when there's none.
async function shareText(text, url) {
  if (navigator.share) { try { await navigator.share(url ? { text, url } : { text }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  copyText(url ? `${text} ${url}` : text, 'Copied, paste it in your group chat');
}
const waLink = text => `https://wa.me/?text=${encodeURIComponent(text)}`;
// A QR code drawn on a canvas (js/vendor/qrcode.js does the maths).
function qrCanvas(text, px = 220) {
  if (typeof qrcode !== 'function') return null;
  try {
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(), m = 2, cell = Math.max(2, Math.floor(px / (n + 2 * m)));
    const c = h('canvas', { class: 'qr', width: (n + 2 * m) * cell, height: (n + 2 * m) * cell, 'aria-label': 'QR code to join' });
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect((k + m) * cell, (r + m) * cell, cell, cell);
    return c;
  } catch { return null; }
}

// ---------- Timers ----------
// Any element with data-deadline counts down; the host's clock is the one that counts (offset fixes the gap).
let clockOffset = 0;
function timerEl(v, big = false) {
  const el = h('div', { class: `timer${big ? ' big' : ''}` }, h('div', { class: 'bar' }), h('b'));
  el.dataset.deadline = v.deadline; el.dataset.total = v.q.time * 1000; if (v.left !== null && v.left !== undefined) el.dataset.left = v.left;
  return el;
}
(function loop() {
  const now = Date.now() + clockOffset;
  for (const el of document.querySelectorAll('.timer')) {
    const total = +el.dataset.total, left = el.dataset.left !== undefined ? +el.dataset.left : Math.max(0, +el.dataset.deadline - now);
    el.querySelector('.bar').style.transform = `scaleX(${Math.max(0, Math.min(1, left / total))})`;
    const s = Math.ceil(left / 1000), b = el.querySelector('b');
    if (b.textContent !== String(s)) { b.textContent = s; if (s <= 5 && s > 0 && el.dataset.left === undefined && el.classList.contains('beep')) sfx('tick'); }
    el.classList.toggle('low', s <= 5); el.classList.toggle('paused', el.dataset.left !== undefined);
  }
  requestAnimationFrame(loop);
})();

// ---------- Sound ----------
let audio = null, muted = store.get('trivia-muted', false);
function sfx(kind) {
  if (muted) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const notes = { tick: [[880, .05]], start: [[523, .1], [784, .14]], right: [[660, .1], [990, .18]], wrong: [[220, .25]], fanfare: [[523, .12], [659, .12], [784, .12], [1047, .35]], join: [[740, .08]] }[kind] ?? [];
    let t = audio.currentTime;
    for (const [f, d] of notes) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + d + .02); t += d * .9;
    }
  } catch {}
}
function muteBtn() {
  const b = h('button', { type: 'button', class: 'icon', 'aria-label': 'Sound on or off', onclick: () => { muted = !muted; store.set('trivia-muted', muted); b.textContent = muted ? '🔇' : '🔊'; } });
  b.textContent = muted ? '🔇' : '🔊'; return b;
}

// ---------- Sponsors ----------
// The organiser's pool of ads plays in turn, each for its own seconds. Pictures and videos come from the https
// addresses the organiser typed; links open in a new tab.
function sponsorReel(list, big = false) {
  if (!list?.length) return null;
  const box = h('aside', { class: `sponsor${big ? ' big' : ''}`, 'aria-label': 'Sponsor' });
  let i = Math.floor(Date.now() / 1000) % list.length, timer = null;
  const paint = () => {
    if (!box.isConnected && timer) { clearTimeout(timer); return; }
    const s = list[i % list.length];
    const media = s.video ? h('video', { src: s.video, autoplay: true, muted: true, loop: true, playsinline: true, class: 'media' })
      : s.image ? h('img', { src: s.image, alt: s.name || 'Sponsor', class: 'media', referrerpolicy: 'no-referrer' }) : null;
    if (media) media.addEventListener('error', () => media.remove());
    if (media?.tagName === 'VIDEO') media.muted = true;
    put(box, h('small', { class: 'tag', text: 'Sponsor' }), media, s.name ? h('h3', { text: s.name }) : null, s.text ? h('p', { text: s.text }) : null,
      s.link ? h('a', { class: 'btn', href: s.link, target: '_blank', rel: 'noopener noreferrer sponsored', text: s.cta || 'Find out more' }) : null,
      list.length > 1 ? h('div', { class: 'dots' }, list.map((_, k) => h('i', { class: k === i % list.length ? 'on' : '' }))) : null);
    box.animate?.([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], 400); // (once per ad, not on every redraw)
    timer = setTimeout(() => { i++; paint(); }, s.seconds * 1000);
  };
  paint();
  return box;
}
const sponsorsFor = (v, where) => v.sponsors?.length && (v.ad || v.settings?.sponsorsIn?.[where]) ? v.sponsors : null;

// ---------- Bits of the game screens ----------
const SHAPES = ['▲', '◆', '●', '■', '★', '⬟'];
const placeText = p => `${p}${p % 100 >= 11 && p % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][p % 10] ?? 'th'}`;
function board(rows, { me = null, scoreKey = 'score', max = 0, teamNames = null } = {}) {
  const list = max ? rows.slice(0, max) : rows;
  return h('ol', { class: 'board' }, list.map(x => h('li', { class: x.id && x.id === me ? 'me' : '' },
    h('span', { class: 'pl', text: x.place }), h('span', { class: 'nm', text: x.name }),
    teamNames && x.team >= 0 ? h('span', { class: `tm t${x.team}`, text: teamNames[x.team] }) : null,
    h('b', { text: x[scoreKey] }))));
}
const rankPlayers = (v, key = 'score') => ranked(v.players.map(p => ({ ...p, score: p[key] })));
