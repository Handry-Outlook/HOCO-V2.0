"""AROME, Météo-France's 1.3 km model, for the drawing page v3/snow-draw.html: the snow of each run as risk areas to start from,
and the run's own path of the low. Open data (Licence Ouverte 2.0), no key.
  arome.py OUT [--keep 8]
writes OUT/arome.json and OUT/arome-<run>.bin.gz. Runs that are there already are not read again."""
import argparse, concurrent.futures as cf, datetime as dt, gzip, json, os, re, struct, sys
import numpy as np, eccodes
from scipy.ndimage import gaussian_filter
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "new-year"))
from sources import UTC, Missing, get, http

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = "https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net/"
START, END = dt.datetime(2027, 1, 1, tzinfo=UTC), dt.datetime(2027, 1, 2, 6, tzinfo=UTC)
LAST = 51                                                    # hours ahead of every run
FORM = 1
# the page's 1 km grid, from AROME's northern edge down
LON, LAT = -10.8 + .015 * np.arange(860), 60.95 - .01 * np.arange(555, 1120)
# as in snow-draw.js: km north of the path and the snow line there, how sharp it is, and the size of one step
LINE, SHARP, STEP, MOST = ([-125, -75, -25, 25, 75, 125], [690, 575, 470, 360, 245, 210]), 80., np.log(3.16), 1.4


def listing(prefix):
    r = http().get(BASE, params={"list-type": 2, "prefix": prefix, "max-keys": 1000}, timeout=30)
    r.raise_for_status()
    return re.findall(r"<Key>([^<]+)</Key>.*?<Size>(\d+)</Size>", r.text)


def heads(url, size):
    """(category, number, hour, level type, start, length) of every message, from the first bytes of each."""
    at, out = 0, []
    while at < size:
        h = get(url, at, min(700, size - at)); n = struct.unpack(">Q", h[8:16])[0]; p = 16
        if h[:4] != b"GRIB": raise RuntimeError("not GRIB: " + url)
        while True:
            m, s = struct.unpack(">IB", h[p:p + 5])
            if s == 4:
                kind = struct.unpack(">H", h[p + 7:p + 9])[0]; hour = struct.unpack(">I", h[p + 18:p + 22])[0]
                out.append((h[p + 9], h[p + 10], kind, hour, h[p + 22], at, n)); break
            p += m
        at += n
    return out


def field(url, at, n):
    h = eccodes.codes_new_from_message(get(url, at, n))
    try:
        g = lambda k: eccodes.codes_get(h, k)
        v = eccodes.codes_get_values(h)
        if g("bitmapPresent"): v = np.where(v == g("missingValue"), np.nan, v)
        return v.reshape(g("Nj"), g("Ni")).astype("f4"), g("latitudeOfFirstGridPointInDegrees"), (g("longitudeOfFirstGridPointInDegrees") + 180) % 360 - 180, g("jDirectionIncrementInDegrees")
    finally:
        eccodes.codes_release(h)


def total(run, h):
    """Snow that has fallen since the start of the run, in mm of water, on the page's grid."""
    if h <= 0: return np.zeros((len(LAT), len(LON)), "f4")
    u = f"{BASE}pnt/{run:%Y-%m-%dT%H}:00:00Z/arome/001/SP2/arome__001__SP2__{h:02d}H__{run:%Y-%m-%dT%H}:00:00Z.grib2"
    r = http().head(u, timeout=30)
    if r.status_code != 200: raise Missing(u)
    _, _, _, _, _, at, n = next(m for m in heads(u, int(r.headers["Content-Length"])) if m[:2] == (1, 66))
    v, lat0, lon0, d = field(u, at, n); v = np.nan_to_num(v)
    j, i = np.rint((lat0 - LAT) / d).astype(int), (LON - lon0) / d; k = np.floor(i + 1e-6).astype(int); e = (i - k).clip(0, 1).astype("f4")
    return (1 - e) * v[j][:, k] + e * v[j][:, k + 1]


def path(run):
    """[lon, lat] of the low, hour by hour, as far as it can be followed."""
    P = f"pnt/{run:%Y-%m-%dT%H}:00:00Z/arome/0025/SP1/"; first = int((START - run).total_seconds() // 3600) - 6; jobs = []
    def scan(k):
        a, b = map(int, re.search(r"__(\d+)H(\d+)H__", k[0]).groups())
        return [] if b < first else [(m[3], BASE + k[0], m[5], m[6]) for m in heads(BASE + k[0], int(k[1])) if m[:2] == (3, 1) and m[3] >= first]
    with cf.ThreadPoolExecutor(6) as ex:
        for q in ex.map(scan, listing(P)): jobs += q
        jobs.sort(); got = list(ex.map(lambda q: field(*q[1:]), jobs))
    chains, out, miss = [], [], 0
    for (h, *_), (v, lat0, lon0, d) in zip(jobs, got):
        z = gaussian_filter(np.nan_to_num(v, nan=np.nanmean(v)), 10) / 100; lat, lon = lat0 - d * np.arange(z.shape[0]), lon0 + d * np.arange(z.shape[1])
        if out: ok = np.hypot((lon[None] - out[-1][0]) * .63, lat[:, None] - out[-1][1]) < 1.2 + .5 * miss      # near the hour before
        else: ok = (lat[:, None] > 48) & (lat[:, None] < 55) & (lon[None] < -3)                                 # it comes in from the west
        j, i = np.unravel_index(np.where(ok, z, 9999).argmin(), z.shape); a, b = slice(max(0, j - 50), j + 51, 10), slice(max(0, i - 80), i + 81, 16)
        if 4 < j < len(lat) - 5 and 4 < i < len(lon) - 5 and np.mean(z[a, b] > z[j, i] + .5) > .8: out.append((lon[i], lat[j])); miss = 0
        else:
            miss += 1
            if miss > 2: chains.append(out); out, miss = [], 0
    q = np.array(max(chains + [out], key=len))
    if len(q) < 4: return []
    k = np.ones(5); n = np.convolve(np.ones(len(q)), k, "same"); lo, la = (np.convolve(q[:, c], k, "same") / n for c in (0, 1))
    return [[round(float(x), 3), round(float(y), 3)] for x, y in zip(lo, la)][::2]


def north(p):
    """Km north of the path, on the page's grid; None without a path."""
    if not p: return None
    q = np.array(p); X, Y = np.meshgrid(LON[::4], LAT[::4]); kx = 111.2 * np.cos(np.radians(Y)); best = np.full(X.shape, 1e9)
    for a, b in zip(q, q[1:]):
        ax, ay, ux, uy = (a[0] - X) * kx, (a[1] - Y) * 111.2, (b[0] - a[0]) * kx, (b[1] - a[1]) * 111.2
        k = np.clip(-(ax * ux + ay * uy) / np.maximum(ux ** 2 + uy ** 2, 1e-9), 0, 1); best = np.minimum(best, np.hypot(ax + k * ux, ay + k * uy))
    o = np.argsort(q[:, 0]); s = np.where(Y >= np.interp(X, q[o, 0], q[o, 1]), 1, -1)
    return np.kron(best * s, np.ones((4, 4)))[:len(LAT), :len(LON)]


def heights():
    with gzip.open(os.path.join(HERE, "..", "..", "v3", "data", "snow-draw", "height.bin.gz")) as f: h = np.frombuffer(f.read(), "u1").reshape(2240, 1720).astype("f4") * 5
    q = h[:, :].reshape(1120, 2, 860, 2).mean((1, 3)); land = (q > 0).astype("f4"); w = gaussian_filter(land, 25)
    return q[555:], (np.where(w > .02, gaussian_filter(q * land, 25) / np.maximum(w, .02), 0))[555:]


def step(h, usual, d):
    """How many steps the height moves a place, as the page does it."""
    S = 245. if d is None else np.interp(d, *LINE)
    return np.clip(np.log((1 + np.exp((S - usual) / SHARP)) / (1 + np.exp((S - h) / SHARP))) / STEP, -MOST, MOST)


def level(mm): return 1 + np.log(np.maximum(mm, 1e-3) / .35) / STEP      # 1 sleet or snow, 2 up to 2 cm, 3 up to 4 cm, from 3.117 up to 6 cm, from 3.47 more


def areas(mm, move, width=3, take=.5):
    """What a place at the usual height around it would get: half of the run's own hills and valleys taken out, and smoothed over
    3 km. With the height put back by the page, 87% of the places get the category that the run itself gives."""
    c = level(mm); wet = np.clip((c + .4) / .6, 0, 1)      # 0 where nothing falls
    return np.clip(gaussian_filter(np.clip(c - take * move, 0, 4) * wet, width), 0, 4)


def main():
    a = argparse.ArgumentParser(); a.add_argument("out"); a.add_argument("--keep", type=int, default=8); a = a.parse_args()
    f = os.path.join(a.out, "arome.json"); old = {}
    if os.path.exists(f):
        with open(f) as q: d = json.load(q)
        if d.get("form") == FORM: old = {r["run"]: r for r in d["runs"] if os.path.exists(os.path.join(a.out, r["file"]))}
    now = dt.datetime.now(UTC); t = now.replace(hour=now.hour // 3 * 3, minute=0, second=0, microsecond=0); runs = []; h = None
    for k in range(24):
        run = t - dt.timedelta(hours=3 * k); id = f"{run:%Y-%m-%dT%HZ}"
        if len(runs) >= a.keep or run + dt.timedelta(hours=LAST) < START + dt.timedelta(hours=9): break
        if id in old: runs.append(old[id]); continue
        try:
            until = min(END, run + dt.timedelta(hours=LAST)); hours = lambda w: int((w - run).total_seconds() // 3600)
            with cf.ThreadPoolExecutor(2) as ex: z1, z0 = ex.map(lambda w: total(run, hours(w)), (until, START))
        except Missing: continue
        p = path(run); h = h or heights(); L = areas(np.maximum(z1 - z0, 0), step(*h, north(p))); name = f"arome-{run:%Y%m%d%H}.bin.gz"
        with open(os.path.join(a.out, name), "wb") as q: q.write(gzip.compress(np.rint(L * 60).astype("u1").tobytes(), 9, mtime=0))
        runs.append({"run": id, "until": f"{until:%Y-%m-%dT%HZ}", "whole": until == END, "file": name, "path": p}); print("arome", id, "until", f"{until:%d %b %H}z", "path", len(p))
    if not runs: return
    with open(f, "w") as q: json.dump({"form": FORM, "grid": [555, 860, len(LAT)], "by": 60, "runs": runs}, q, separators=(",", ":"))
    for n in os.listdir(a.out):
        if re.fullmatch(r"arome-\d{10}\.bin\.gz", n) and n not in {r["file"] for r in runs}: os.remove(os.path.join(a.out, n))


if __name__ == "__main__":
    main()
