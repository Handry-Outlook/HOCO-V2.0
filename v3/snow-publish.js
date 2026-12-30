// Puts the picture of snow-draw.html on the home page and New Year Watch. It uses the sign-in of the Forecast Desk, which this browser keeps for
// both pages; what an account may write is decided by the rules of that project, not here. Firebase is only loaded once it is needed.
const $ = (id) => document.getElementById(id), FB = 'https://www.gstatic.com/firebasejs/10.8.0/firebase-', ID = 'snow-graphic';
let fb = null, user = null, shot = null, busy = false, ask = false;      // ask: sign in without a picture, to take one down
const pad = (n) => String(n).padStart(2, '0'), local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const say = (t, bad) => { $('pubSay').textContent = t; $('pubSay').classList.toggle('bad', !!bad); };
const why = (e) => /permission|unauthorized/i.test(e.code || '') ? 'This account is not allowed to publish here. Nothing changed on HOCO.' : /network|unavailable|retry-limit/i.test(e.code || '') ? 'No connection to HOCO. Try again in a moment.' : e.message || 'Something went wrong.';

async function load() {
  if (fb) return; let got; try { got = await Promise.all([...['app', 'auth', 'firestore', 'storage'].map(n => FB + n + '.js'), './manual-outlook.js?v=5'].map(u => import(u))); } catch { throw Error('The sign-in could not be loaded. Check the connection and try again.'); }
  const [a, u, f, s, { GENWEATHER_CONFIG }] = got;
  const app = a.initializeApp(GENWEATHER_CONFIG);      // the default name, as on the Forecast Desk: one sign-in for both
  const o = { ...u, ...f, ...s, auth: u.getAuth(app), db: f.getFirestore(app), files: s.getStorage(app) };
  await new Promise(ok => { let first = true; o.onAuthStateChanged(o.auth, (x) => { user = x; if (first) { first = false; ok(); } else show(); }); }); fb = o;
}
function show() {
  $('pubOpen').hidden = !!shot || ask && !user; $('pubLogin').hidden = !(shot || ask) || !!user; $('pubCheck').hidden = !shot || !user; $('pubOut').hidden = !user; $('pubWho').textContent = user ? 'Signed in as ' + user.email : '';
}
async function out() {
  try { const g = await window.snowGraphic.current(); $('pubNow').textContent = g ? `On HOCO now: “${g.title}”, published ${window.snowGraphic.clock(g.made)}. It goes away ${window.snowGraphic.clock(g.until)}.` : 'No snow graphic is on HOCO now.'; $('pubDown').hidden = !g; }
  catch { $('pubNow').textContent = 'Could not check what is on HOCO now.'; }
}
async function run(label, f) {
  if (busy) return; busy = true; say(label); for (const b of $('publish').querySelectorAll('button')) b.disabled = true;
  try { await f(); } catch (e) { console.warn(e); say(why(e), true); } finally { busy = false; for (const b of $('publish').querySelectorAll('button')) b.disabled = false; show(); }
}
const blob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('The picture could not be made.')), type, q));
function drop() { if (shot) URL.revokeObjectURL(shot.src); shot = null; ask = false; }

/** picture() draws the picture as it is now and gives [canvas, time]; words() the title, second line and note. */
export function publishing(picture, words, empty) {
  const from = new Date(), usual = new Date('2027-01-02T12:00Z'); $('pubUntil').value = local(usual - from > 36e5 ? usual : new Date(+from + 864e5));
  $('pubOpen').onclick = () => run('Making the picture…', async () => {
    if (empty()) throw Error('Draw something first.'); const got = await picture(); if (!got) throw Error('The map is still loading. Try again in a moment.');
    const b = await blob(got[0], 'image/jpeg', .92); shot = { canvas: got[0], made: got[1], words: words(), b, src: URL.createObjectURL(b) }; $('pubPic').src = shot.src;
    try { await load(); } catch (e) { drop(); throw e; } say('');
  });
  $('pubCancel').onclick = $('pubCancel2').onclick = () => { drop(); say(''); show(); };
  $('pubLogin').onsubmit = (e) => { e.preventDefault(); run('Signing in…', async () => {
    try { user = (await fb.signInWithEmailAndPassword(fb.auth, $('pubEmail').value.trim(), $('pubPass').value)).user; } catch (x) { throw /invalid|wrong|user-not-found/i.test(x.code || '') ? Error('Email or password is not right.') : x; }
    $('pubPass').value = ''; say(shot ? '' : 'Signed in. Press Take it down again.'); ask = false;
  }); };
  $('pubGo').onclick = () => run('Publishing…', async () => {
    const until = new Date($('pubUntil').value); if (!(until > new Date())) throw Error('Choose a time in the future to take it down.');
    const name = `forecast-posters/${ID}/snow-${shot.made.toISOString().slice(0, 19).replace(/[:T]/g, '-')}`; let file;
    try { file = fb.ref(fb.files, name + '.jpg'); await fb.uploadBytes(file, shot.b, { contentType: 'image/jpeg' }); }
    catch (e) { if (!/unauthorized/.test(e.code || '')) throw e; file = fb.ref(fb.files, name + '.png'); await fb.uploadBytes(file, await blob(shot.canvas, 'image/png'), { contentType: 'image/png' }); }      // the outlook posters are PNG
    const url = await fb.getDownloadURL(file), now = new Date().toISOString();
    // no validFrom and no createdAt, and a draft: the lists of outlooks, here and in the old tool, leave it out
    await fb.setDoc(fb.doc(fb.db, 'forecasts_v2', ID), { kind: 'snow', isActive: false, isDraft: true, live: true, ...shot.words, posterUrl: url, madeAt: shot.made.toISOString(), showUntil: until.toISOString(), updatedAt: now, authorUid: user.uid });
    drop(); say('Published. It is on the home page and New Year Watch now.'); await out();
  });
  $('pubDown').onclick = () => { if (confirm('Take the snow graphic off HOCO?')) run('Taking it down…', async () => {
    await load(); if (!user) { ask = true; say('Sign in first.'); return; }
    await fb.updateDoc(fb.doc(fb.db, 'forecasts_v2', ID), { live: false, updatedAt: new Date().toISOString() }); say('Taken down.'); await out();
  }); };
  $('pubOut').onclick = () => run('Signing out…', async () => { await fb.signOut(fb.auth); user = null; say('Signed out, also on the Forecast Desk.'); });
  show(); out();
}
