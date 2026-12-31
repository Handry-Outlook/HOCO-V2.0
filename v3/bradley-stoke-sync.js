// Keeps the weather diary the same on every device: a copy in the database of the outlooks, written with the sign-in of the Forecast Desk. One record for each year.
// The records are drafts without a date, so the lists of outlooks leave them out. Firebase is only loaded once somebody signs in, or did so on this device before.
const FB = 'https://www.gstatic.com/firebasejs/10.8.0/firebase-', FLAG = 'hoco-my-weather-sync', FIRST = 2020;
let fb = null, user = null, busy = false, more = false, hooks = null, all = true;
export const year = (q) => Math.max(FIRST, new Date(q.t).getFullYear());
/** Two lists of readings as one: of each reading, the version that was changed last. */
export function merge(a, b) { const m = new Map(a.map(q => [q.id, q])); for (const q of b) { const o = m.get(q.id); if (!o || q.u > o.u) m.set(q.id, q); } return [...m.values()]; }
const why = (e) => /permission|unauthorized/i.test(e.code || '') ? 'This account may not save there. Your readings are still safe on this device.' : /unavailable|network|deadline|failed-precondition/i.test(e.code || '') || !navigator.onLine ? 'No connection now. Saved on this device; your other devices get it once you are online.' : e.message || 'Something went wrong.';

async function load() {
  if (fb) return; let got; try { got = await Promise.all([...['app', 'auth', 'firestore'].map(n => FB + n + '.js'), './manual-outlook.js?v=5'].map(u => import(u))); } catch { throw Error('The sign-in could not be loaded. Check the connection and try again.'); }
  const [a, u, f, { GENWEATHER_CONFIG }] = got, app = a.initializeApp(GENWEATHER_CONFIG), o = { ...u, ...f, auth: u.getAuth(app), db: f.getFirestore(app) };      // the default name, as on the Forecast Desk: one sign-in for both
  await new Promise(ok => { let first = true; o.onAuthStateChanged(o.auth, (x) => { user = x; if (first) { first = false; ok(); } else hooks.who(user); }); }); fb = o; hooks.who(user);
}
/** Brings this device and the database together, for the years given or, the first time, for all of them. */
async function both() {
  const now = new Date().getFullYear(), mine = hooks.get(), years = new Set([now, ...mine.filter(q => all || q.wait).map(year)]); if (all) for (let y = FIRST; y <= now; y++) years.add(y);
  let sum = [];
  for (const y of years) {
    const ref = fb.doc(fb.db, 'forecasts_v2', `bradley-stoke-${y}`), here = mine.filter(q => year(q) === y).map(({ wait, ...q }) => q);
    sum = sum.concat(await fb.runTransaction(fb.db, async (tx) => {
      const s = await tx.get(ref), old = s.exists() ? JSON.parse(s.data().data || '[]') : [], one = merge(old, here), text = JSON.stringify(one.sort((a, b) => a.t < b.t ? -1 : 1)); if (text.length > 95e4) throw Error(`There is no more room for ${y}. Save your readings as a file; they are still on this device.`);
      if (here.some(q => { const o = old.find(z => z.id === q.id); return !o || q.u > o.u; })) tx.set(ref, { kind: 'diary', isActive: false, isDraft: true, data: text, updatedAt: new Date().toISOString(), authorUid: user.uid }); return one;
    }));
  }
  all = false; hooks.put(sum);
}
export async function sync() {
  if (!user) return; if (busy) { more = true; return; } busy = true; hooks.say('Saving to your other devices…');
  try { do { more = false; await both(); } while (more); hooks.say(`The same on all your devices. Checked at ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.`); } catch (e) { console.warn(e); all = true; hooks.say(why(e), true); } finally { busy = false; }
}
export const signedIn = () => !!user;
export async function start(h) { hooks = h; addEventListener('online', () => sync()); document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); }); let on = false; try { on = localStorage.getItem(FLAG) === '1'; } catch { /* a private window */ } if (!on) return; try { await load(); await sync(); } catch (e) { h.say(why(e), true); } }
export async function signIn(email, pass) {
  await load(); try { user = (await fb.signInWithEmailAndPassword(fb.auth, email, pass)).user; } catch (e) { throw /invalid|wrong|user-not-found/i.test(e.code || '') ? Error('Email or password is not right.') : Error(why(e)); }
  try { localStorage.setItem(FLAG, '1'); } catch { /* a private window */ } all = true; hooks.who(user); await sync();
}
export async function signOut() { await fb.signOut(fb.auth); user = null; try { localStorage.removeItem(FLAG); } catch { /* nothing to remove */ } hooks.who(null); hooks.say('Signed out, also on the Forecast Desk. Your readings stay on this device.'); }
/** Ready to sign in without typing, when this browser is signed in on the Forecast Desk already. */
export async function wake() { await load(); if (user) { try { localStorage.setItem(FLAG, '1'); } catch { /* a private window */ } all = true; await sync(); } return !!user; }
