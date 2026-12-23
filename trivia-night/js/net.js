// Trivia Night rooms, over the Arcade's Supabase Realtime (the same server as Game Night and Card Lime). The host's
// browser runs the game and broadcasts what everyone may see (publicView: no right answer until it's revealed).
// Players send their answers to the host sealed with a key only they and the host share (ECDH, then AES-GCM), so
// nobody can read or fake someone else's answer off the network. Presence on the channel says who's connected.
// With ?net=local, a BroadcastChannel stands in for Supabase, so the headless test can run players as tabs.
const ARCADE_URL = 'https://xatgyulmwulwyizghcuc.supabase.co';
const ARCADE_KEY = 'sb_publishable_xp9EL9y0Zais0aUlKvirpw_frE_AJCf'; // public by design (the Arcade's key)
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O: easy to read out
const newCode = () => Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(rand() * CODE_LETTERS.length)]).join('');
const cleanCode = text => String(text).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16); // custom codes: up to 16 letters or numbers
const localNet = typeof location !== 'undefined' && new URLSearchParams(location.search).get('net') === 'local';
const wait = ms => new Promise(r => setTimeout(r, ms));

// { ready, on(event, fn), send(event, data), track(meta), people(), close() }. 'presence' fires when people
// change, 'up' each time the channel (re)connects, 'down' when it drops.
let sb = null;
function realChannel(name, key) {
  sb ??= window.supabase.createClient(ARCADE_URL, ARCADE_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'trivia-rooms' }, realtime: { params: { eventsPerSecond: 40 } } });
  const fns = {}, emit = (e, d) => (fns[e] ?? []).forEach(f => { try { f(d); } catch (err) { console.error(err); } });
  const ch = sb.channel(name, { config: { presence: { key }, broadcast: { self: false } } });
  let meta = null, first = true;
  ch.on('broadcast', { event: 'm' }, ({ payload }) => emit(payload.e, payload.d));
  ch.on('presence', { event: 'sync' }, () => emit('presence'));
  const ready = new Promise((res, rej) => ch.subscribe(status => {
    if (status === 'SUBSCRIBED') { if (meta) ch.track(meta).catch(() => {}); first = false; res(); emit('up'); }
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') { if (first) rej(new Error("Can't reach the game server. Check your connection.")); else emit('down'); }
  }));
  return {
    ready, on: (e, f) => (fns[e] ??= []).push(f),
    send: (e, d) => ch.send({ type: 'broadcast', event: 'm', payload: { e, d } }),
    track: m => { meta = m; return ch.track(m); },
    people: () => Object.entries(ch.presenceState()).map(([k, v]) => ({ key: k, ...v[0] })),
    close: () => sb.removeChannel(ch).catch(() => {}),
  };
}
function localChannel(name, key) {
  const bc = new BroadcastChannel(`trivia-${name}`), fns = {}, seen = new Map();
  const emit = (e, d) => (fns[e] ?? []).forEach(f => { try { f(d); } catch (err) { console.error(err); } });
  let meta = null;
  bc.onmessage = ({ data }) => {
    if (data.p) { const had = seen.has(data.p); seen.set(data.p, { meta: data.meta, t: Date.now() }); if (!had) emit('presence'); }
    else if (data.gone) { if (seen.delete(data.gone)) emit('presence'); }
    else emit(data.e, structuredClone(data.d));
  };
  const beat = setInterval(() => {
    if (meta) bc.postMessage({ p: key, meta });
    let changed = false;
    for (const [k, v] of seen) if (Date.now() - v.t > 3000) { seen.delete(k); changed = true; }
    if (changed) emit('presence');
  }, 800);
  setTimeout(() => emit('up'), 0);
  return {
    ready: Promise.resolve(), on: (e, f) => (fns[e] ??= []).push(f),
    send: (e, d) => bc.postMessage({ e, d }),
    track: m => { meta = m; bc.postMessage({ p: key, meta }); return Promise.resolve(); },
    people: () => [...seen].map(([k, v]) => ({ key: k, ...v.meta })).concat(meta ? [{ key, ...meta }] : []),
    close: () => { if (meta) bc.postMessage({ gone: key }); clearInterval(beat); bc.close(); return Promise.resolve(); },
  };
}
const openChannel = (name, key) => (localNet ? localChannel : realChannel)(name, key);

// ---------- Sealing ----------
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function keyPair() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
  return { kp, pub: await crypto.subtle.exportKey('jwk', kp.publicKey) };
}
async function sharedKey(kp, pubJwk) {
  const pub = await crypto.subtle.importKey('jwk', pubJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  return crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, kp.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)))) };
}
const unseal = async (key, box) => JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct))));

// ---------- The host ----------
// ev: join(id, name) -> null to let them in, or why not; msg(id, msg); presence(Set of ids here); joined(id).
// Returns { state(view), close() }. hk names this hosting session, so players notice when the host reloads.
async function hostRoom(code, ev, resuming = false) {
  const { kp, pub } = await keyPair(), hk = newId(), me = `host-${hk}`;
  const main = openChannel(`trivia-${code}`, me), keys = new Map(); // id -> { key, pubStr }
  let last = null;
  main.on('hello', async d => {
    if (typeof d?.id !== 'string' || d.id.length > 20 || !d.pub) return;
    const pubStr = JSON.stringify(d.pub), old = keys.get(d.id);
    if (old?.pubStr !== pubStr) {
      const why = ev.join(d.id, String(d.name ?? 'Player').slice(0, 20));
      if (why) return main.send('nope', { to: d.id, why });
      try { keys.set(d.id, { pubStr, key: await sharedKey(kp, d.pub) }); } catch { return; }
    }
    main.send('welcome', { to: d.id, pub, hk });
    ev.joined(d.id);
  });
  main.on('msg', async d => {
    const k = keys.get(d?.id);
    if (!k || !d.box) return;
    let msg; try { msg = await unseal(k.key, d.box); } catch { return; }
    if (msg?.id === d.id) ev.msg(d.id, msg);
  });
  const presence = () => ev.presence(new Set(main.people().map(p => p.key)));
  main.on('presence', () => { presence(); setTimeout(presence, 4000); });
  main.on('sync', () => { if (last) main.send('state', last); });
  await main.ready;
  // A code someone else is hosting right now can't be used twice (a resumed game takes its code back).
  if (!resuming) {
    await wait(localNet ? 1800 : 1500);
    if (main.people().some(p => p.host && p.key !== me)) { main.close(); throw new Error(`Someone is already hosting with the code ${code}. Pick another.`); }
  }
  await main.track({ host: true });
  return {
    code, hk,
    state(v) { last = { ...v, hk }; main.send('state', last); },
    kick(id, why) { keys.delete(id); main.send('nope', { to: id, why }); },
    close() { main.send('closed', {}); setTimeout(() => main.close(), 300); },
  };
}

// ---------- A player ----------
// ev: state(view), closed(why), host(here), welcome(). Resolves to { send(msg), leave() } once the host lets them
// in, or rejects with a message for the player. When the host reloads (a new hk), the player says hello again.
async function joinRoom(code, id, name, ev) {
  const main = openChannel(`trivia-${code}`, id);
  await main.ready;
  await main.track({ name });
  let hostKey = null;
  for (let k = 0; k < 30 && !hostKey; k++) { await wait(250); hostKey = main.people().find(p => p.host)?.key; }
  if (!hostKey) { main.close(); throw new Error('Game not found. Check the code with your host.'); }
  let kp = null, pub = null, key = null, hk = null, closed = false, hostHere = true, helloing = false;
  const hello = async () => {
    if (helloing || closed) return; helloing = true;
    ({ kp, pub } = await keyPair()); key = null;
    for (let k = 0; k < 8 && !key && !closed; k++) { main.send('hello', { id, name, pub }); await wait(k < 2 ? 1500 : 3000); }
    helloing = false;
  };
  const room = {
    async send(msg) { if (key) main.send('msg', { id, box: await seal(key, { ...msg, id }) }); },
    leave() { if (closed) return; closed = true; main.close(); },
  };
  main.on('state', v => { if (closed) return; if (key && v.hk !== hk) hello(); ev.state(v); });
  main.on('closed', () => { if (!closed) { room.leave(); ev.closed('The host ended the game.'); } });
  main.on('up', () => main.send('sync', {}));
  main.on('presence', () => {
    const h = main.people().find(p => p.host);
    const now = !!h;
    if (now !== hostHere) { hostHere = now; ev.host(now); if (now) main.send('sync', {}); }
  });
  return new Promise((resolve, reject) => {
    let done = false;
    main.on('nope', d => {
      if (d?.to !== id || closed) return;
      closed = true; main.close();
      if (!done) { done = true; reject(new Error(d.why)); } else ev.closed(d.why);
    });
    main.on('welcome', async d => {
      if (d?.to !== id || !kp) return;
      try { key = await sharedKey(kp, d.pub); hk = d.hk; } catch { return; }
      main.send('sync', {});
      if (!done) { done = true; resolve(room); }
    });
    hello().then(() => { if (!done && !key) { done = true; closed = true; main.close(); reject(new Error("The host didn't answer. Try again.")); } });
  });
}
