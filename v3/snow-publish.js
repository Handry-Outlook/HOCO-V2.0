// Puts the picture of snow-draw.html on the home page and New Year Watch. It uses the sign-in of the Forecast Desk, which this browser keeps for
// both pages; what an account may write is decided by the rules of that project, not here. Firebase is only loaded once it is needed.
const $ = (id) => document.getElementById(id), FB = 'https://www.gstatic.com/firebasejs/10.8.0/firebase-', ID = 'snow-graphic';
let fb = null, user = null, shot = null, busy = false, ask = false;      // ask: sign in without a picture, to take one down
const pad = (n) => String(n).padStart(2, '0'), local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const say = (t, bad) => { $('pubSay').textContent = t; $('pubSay').classList.toggle('bad', !!bad); };
const why = (e) => /permission|unauthorized/i.test(e.code || '') ? 'This account is not allowed to publish here. Nothing changed on HOCO.' : /network|unavailable|retry-limit/i.test(e.code || '') ? 'No connection to HOCO. Try again in a moment.' : e.message || 'Something went wrong.';

async function load() {
  if (fb) return; let got; try { got = await Promise.all([...['app', 'auth', 'firestore'].map(n => FB + n + '.js'), './manual-outlook.js?v=5'].map(u => import(u))); } catch { throw Error('The sign-in could not be loaded. Check the connection and try again.'); }
  const [a, u, f, { GENWEATHER_CONFIG }] = got;
  const app = a.initializeApp(GENWEATHER_CONFIG);      // the default name, as on the Forecast Desk: one sign-in for both
  const o = { ...u, ...f, auth: u.getAuth(app), db: f.getFirestore(app) };
  await new Promise(ok => { let first = true; o.onAuthStateChanged(o.auth, (x) => { user = x; if (first) { first = false; ok(); } else show(); }); }); fb = o;
}
function show() {
  $('pubOpen').hidden = !!shot || ask && !user; $('pubLogin').hidden = !(shot || ask) || !!user; $('pubCheck').hidden = !shot || !user; $('pubOut').hidden = !user; $('pubWho').textContent = user ? 'Signed in as ' + user.email : '';
}
async function out() {
  try { const g = await window.snowGraphic.current(); $('pubNow').textContent = g ? `On HOCO now: “${g.title}”, published ${window.snowGraphic.clock(g.made)}. It goes away ${window.snowGraphic.clock(g.until)}.` : 'No graphic is on HOCO now.'; $('pubDown').hidden = !g; }
  catch { $('pubNow').textContent = 'Could not check what is on HOCO now.'; }
}
async function run(label, f) {
  if (busy) return; busy = true; say(label); for (const b of $('publish').querySelectorAll('button')) b.disabled = true;
  try { await f(); } catch (e) { console.warn(e); say(why(e), true); } finally { busy = false; for (const b of $('publish').querySelectorAll('button')) b.disabled = false; show(); }
}
/** The picture as text, small enough for one record: that project has no file storage, and a record holds at most 1 MB. */
function pack(from) {
  const c = document.createElement('canvas'); c.width = Math.min(from.width, Math.round(Math.sqrt(2.05e6 * from.width / from.height))); c.height = Math.round(from.height / from.width * c.width); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(from, 0, 0, c.width, c.height);
  for (let q = .88; q > .4; q -= .08) { const t = c.toDataURL('image/jpeg', q); if (t.startsWith('data:image/jpeg') && t.length < 56e4) return t; }
  throw Error('The picture could not be made small enough to publish.');
}
function drop() { shot = null; ask = false; }

/** recipe() gives what a browser needs to make the map again, as text, or null. picture() draws the picture as it is now and gives [canvas, time]; words() the title, second line and note. */
export function publishing(picture, words, empty, recipe) {
  const from = new Date(), usual = new Date('2027-01-02T12:00Z'); $('pubUntil').value = local(usual - from > 36e5 ? usual : new Date(+from + 864e5));
  $('pubOpen').onclick = () => run('Making the picture…', async () => {
    if (empty()) throw Error('Draw something first.'); const got = await picture(); if (!got) throw Error('The map is still loading. Try again in a moment.');
    const map = recipe(); shot = { made: got[1], words: words(), picture: pack(got[0]), map: map && map.length < 42e4 ? map : null }; $('pubMap').textContent = shot.map ? 'Visitors see it as a map to zoom and tap, with this picture one press away.' : 'This drawing can only go out as a picture, not as a map to zoom.'; $('pubPic').src = shot.picture;
    try { await load(); } catch (e) { drop(); throw e; } say('');
  });
  $('pubCancel').onclick = $('pubCancel2').onclick = () => { drop(); say(''); show(); };
  $('pubLogin').onsubmit = (e) => { e.preventDefault(); run('Signing in…', async () => {
    try { user = (await fb.signInWithEmailAndPassword(fb.auth, $('pubEmail').value.trim(), $('pubPass').value)).user; } catch (x) { throw /invalid|wrong|user-not-found/i.test(x.code || '') ? Error('Email or password is not right.') : x; }
    $('pubPass').value = ''; say(shot ? '' : 'Signed in. Press Take it down again.'); ask = false;
  }); };
  $('pubGo').onclick = () => run('Publishing…', async () => {
    const until = new Date($('pubUntil').value); if (!(until > new Date())) throw Error('Choose a time in the future to take it down.');
    const now = new Date().toISOString();
    // no validFrom and no createdAt, and a draft: the lists of outlooks, here and in the old tool, leave it out
    await fb.setDoc(fb.doc(fb.db, 'forecasts_v2', ID), { kind: 'snow', isActive: false, isDraft: true, live: true, ...shot.words, picture: shot.picture, hasMap: !!shot.map, map: shot.map || '', madeAt: shot.made.toISOString(), showUntil: until.toISOString(), updatedAt: now, authorUid: user.uid });
    drop(); say('Published. It is on the home page and New Year Watch now.'); await out();
  });
  $('pubDown').onclick = () => { if (confirm('Take the graphic off HOCO?')) run('Taking it down…', async () => {
    await load(); if (!user) { ask = true; say('Sign in first.'); return; }
    await fb.updateDoc(fb.doc(fb.db, 'forecasts_v2', ID), { live: false, updatedAt: new Date().toISOString() }); say('Taken down.'); await out();
  }); };
  $('pubOut').onclick = () => run('Signing out…', async () => { await fb.signOut(fb.auth); user = null; say('Signed out, also on the Forecast Desk.'); });
  show(); out();
}
