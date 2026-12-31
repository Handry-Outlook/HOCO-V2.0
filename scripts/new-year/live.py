"""Where the New Year low really is, hour by hour, for the live part of v3/new-year.html, and where every run said it would be.
  python live.py OUT        writes OUT/live.json, OUT/isobars.json and OUT/tracks.json; build.py calls it, and it does nothing if it ran a few minutes ago

The real position comes from analyses: a model's picture of the weather at that hour, made from measurements.
  - over the British Isles: the Met Office's 2 km model, a new analysis every hour, about 3 hours late
  - further out: NOAA's GFS and ECMWF, every 6 hours; when both have the hour, the point half way between them
As a check, the position on the chart that forecasters draw at Deutscher Wetterdienst goes with it (chart.py).
Between and after the analyses it is a forecast of a few hours. The low is found in the same way as in the ensembles (track.py), on the
same grid, so that the pressures can be compared. Hours count from 00:00 UTC on 31 December."""
import base64, csv, glob, io, json, os, sys
import datetime as dt
from concurrent.futures import ThreadPoolExecutor
import h5py, numpy as np
from scipy.interpolate import RBFInterpolator
import eccodes
from sources import LAT, LON, MODELS, UTC, Missing, bilinear, get, http
import chart, single, track

START = dt.datetime(2026, 12, 31, tzinfo=UTC)
FIRST, LAST = -6, 66                 # hours followed
EVERY = 8                            # minutes between two updates
UKV = "https://met-office-atmospheric-model-data.s3.eu-west-2.amazonaws.com/uk-deterministic-2km"
GFS = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
AREA = (46, -20, 63, 6)              # of the measurements: south, west, north, east
HERE = os.path.dirname(os.path.abspath(__file__))


def read(*p):
    try:
        with open(os.path.join(*p)) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def write(out, name, d):
    with open(os.path.join(out, name + ".new"), "w") as f:
        json.dump(d, f, separators=(",", ":"))
    os.replace(os.path.join(out, name + ".new"), os.path.join(out, name))


# ---------- the runs: where each one had the low ----------
def interp(t, h):
    """[lon, lat, pressure] of a track [[hour, lon, lat, pressure, ...], ...] at hour h, or None."""
    for a, b in zip(t, t[1:]):
        if a[0] <= h <= b[0] and b[0] - a[0] <= 12:
            f = (h - a[0]) / (b[0] - a[0])
            return [a[k] + f * (b[k] - a[k]) for k in (1, 2, 3)]
    return None


def middle(members):
    """The average of the members' lows at every hour that at least half of them have, without the ones that follow another low."""
    ts = [m["t"] for m in members if m.get("t")]
    out = []
    for h in sorted({p[0] for t in ts for p in t}):
        p = np.array([p[1:4] for t in ts for p in t if p[0] == h], float)
        if len(p) < .5 * len(members):
            continue
        c = np.median(p, 0)
        d = track.km(p[:, 0], p[:, 1], c[0], c[1])
        q = p[d < 600]
        a = q.mean(0)
        out.append([h, round(a[0], 2), round(a[1], 2), round(a[2], 1), int(round(np.sqrt((track.km(q[:, 0], q[:, 1], a[0], a[1]) ** 2).mean())))])
    return out


def paths(d):
    main = next((m["t"] for m in d["members"] if m["m"] == 0 and m.get("t")), [])
    return {"avg": middle(d["members"]), "main": [[p[0], round(p[1], 2), round(p[2], 2), round(p[3], 1)] for p in main]}


def runs(out):
    t = {}
    for d in (read(HERE, "seed", "tracks.json"), read(out, "tracks.json")):
        for i, r in d.get("runs", {}).items():
            t.setdefault(i, {}).update(r)
    for f in glob.glob(os.path.join(out, "models", "*.json")) + glob.glob(os.path.join(out, "members", "*-*.json")):
        d = read(f)
        if any(m.get("t") for m in d.get("members", [])) and d["run"] not in t.get(d["id"], {}):
            t.setdefault(d["id"], {})[d["run"]] = paths(d)
    return {i: dict(sorted(t[i].items())) for i in MODELS if i in t}


def guess(t):
    """About where the low should be: the middle of the newest run of every ensemble. -> function of the hour"""
    new = [r[max(r)]["avg"] for r in t.values() if r and r[max(r)]["avg"]]

    def at(h):
        p = [q for a in new if (q := interp(a, h))]
        if p:
            return np.median(np.array(p), 0)[:2]
        a = [x for x in new if len(x) > 1]
        if not a or h > min(x[0][0] for x in a):
            return None
        p = [[x[0][k] + (h - x[0][0]) * (x[1][k] - x[0][k]) / (x[1][0] - x[0][0]) for k in (1, 2)] for x in a]      # before the first hour: straight back
        return np.median(np.array(p), 0)
    return at


# ---------- the maps ----------
def gfs(run, h):
    u = f"{GFS}/gfs.{run:%Y%m%d/%H}/atmos/gfs.t{run:%H}z.pgrb2.0p25.f{h:03d}"
    rows = [r.split(":") for r in get(u + ".idx", tries=3).decode().splitlines() if r]
    k = next(i for i, r in enumerate(rows) if r[3] == "PRMSL")
    m = eccodes.codes_new_from_message(get(u, int(rows[k][1]), int(rows[k + 1][1]) - int(rows[k][1])))
    try:
        a = eccodes.codes_get_values(m).reshape(721, 1440) / 100
    finally:
        eccodes.codes_release(m)
    return bilinear(90, -.25, 0, .25, a, LAT, WEST, True)


def ecmwf(run):
    return MODELS["ifs"].field(run, 0, 0, "msl")


WEST = np.arange(-50, 20.01, .5)     # further west than the page's grid, where the low forms


def ukv(run, h):
    """On a grid of half a degree, each point the mean of the 2 km squares around it; NaN outside the model's area."""
    v = run + dt.timedelta(hours=h)
    with h5py.File(io.BytesIO(get(f"{UKV}/{run:%Y%m%dT%H%MZ}/{v:%Y%m%dT%H%MZ}-PT{h:04d}H00M-pressure_at_mean_sea_level.nc", tries=3))) as f:
        a = f["air_pressure_at_sea_level"][:] / 100 if "air_pressure_at_sea_level" in f else next(f[k] for k in f if f[k].ndim == 2 and f[k].shape[0] > 500)[:] / 100
        x, y = f["projection_x_coordinate"][:], f["projection_y_coordinate"][:]
    s = np.arange(-.2, .21, .1)
    lo, la = np.meshgrid((WEST[:, None] + s).ravel(), (LAT[:, None] + s).ravel())
    X, Y = laea(lo, la)
    i, j = np.rint((X - x[0]) / (x[1] - x[0])).astype(int), np.rint((Y - y[0]) / (y[1] - y[0])).astype(int)
    ok = (i >= 0) & (i < len(x)) & (j >= 0) & (j < len(y))
    b = np.full(X.shape, np.nan)
    b[ok] = a[j[ok], i[ok]]
    return b.reshape(len(LAT), 5, len(WEST), 5).mean((1, 3))


def laea(lon, lat, lat0=54.9, lon0=-2.5):
    e2 = 0.00669438002290; e = e2 ** .5; R = 6378137.0
    q = lambda s: (1 - e2) * (s / (1 - e2 * s * s) - np.log((1 - e * s) / (1 + e * s)) / (2 * e))
    p, l, qp = np.radians(lat), np.radians(np.asarray(lon) - lon0), q(1.0)
    b, b0 = np.arcsin(np.clip(q(np.sin(p)) / qp, -1, 1)), np.arcsin(q(np.sin(np.radians(lat0))) / qp)
    s0 = np.sin(np.radians(lat0)); D = np.cos(np.radians(lat0)) / np.sqrt(1 - e2 * s0 * s0) / (np.sqrt(qp / 2) * np.cos(b0)); Rq = R * np.sqrt(qp / 2)
    B = Rq * np.sqrt(2 / (1 + np.sin(b0) * np.sin(b) + np.cos(b0) * np.cos(b) * np.cos(l)))
    return B * D * np.cos(b) * np.sin(l), B / D * (np.cos(b0) * np.sin(b) - np.sin(b0) * np.cos(b) * np.cos(l))


# ---------- the low ----------
def find(p, lon, near, far=450):
    """The low closest to a place, [lon, lat, pressure], or None when nothing there is closed and at least 1 hPa deep."""
    best = None
    for l in track.lows(p, lon, LAT):
        d = track.km(l[0], l[1], *near)
        if l[3] >= 1 and d < far and (best is None or d - 40 * l[3] < best[0]):
            best = d - 40 * l[3], l[:3]
    return best and best[1]


def newest(ready, t, step, back):
    """The newest run at or before t that can be read, and its map: (run, hours ahead, map)."""
    r = t.replace(hour=t.hour // step * step)
    for _ in range(back):
        try:
            return r, int((t - r).total_seconds() // 3600), ready(r, int((t - r).total_seconds() // 3600))
        except (Missing, StopIteration, RuntimeError, OSError):
            r -= dt.timedelta(hours=step)
    return None


def one(h, near):
    """The low at one hour: [h, lon, lat, pressure, source, hours ahead, km between the analyses or None, final] or [h, None]."""
    t = START + dt.timedelta(hours=h)
    far = newest(gfs, t, 6, 5)
    a = far and find(far[2], WEST, near)
    others = []
    if h % 6 == 0:
        try:
            e = find(ecmwf(t), LON, near) if near[0] > -38 else None
            if e:
                others.append(e)
        except (Missing, RuntimeError, OSError):
            pass
    place = a[:2] if a else near
    X, Y = laea(np.array(place[0]), np.array(place[1]))
    if -1010e3 < X < 775e3 and -885e3 < Y < 750e3:       # at least 150 km inside the 2 km model
        fine = newest(ukv, t, 1, 9)
        if fine:
            m = fine[2]
            bad = np.isnan(m)
            if far:
                m = np.where(bad, far[2] + np.nanmean(m - far[2]), m)
            elif bad.any():
                m = np.where(bad, np.nanmean(m), m)
            u = find(m, WEST, place, 300)
            if u:
                gap = max([track.km(*u[:2], *o[:2]) for o in others + ([a] if a and far[1] == 0 else [])], default=None)
                return [h, *np.round(u[:2], 2).tolist(), round(u[2], 1), "ukv", fine[1], gap if gap is None else int(round(gap)), fine[1] == 0]
    if not a:
        return [h, None, "gfs", far[1] if far else None, bool(far) and far[1] < 6]
    gap = None
    if others and far[1] == 0:
        gap = int(round(track.km(*a[:2], *others[0][:2])))
        a = np.mean([a, others[0]], 0)
    # done when the last run before the hour has been used and, for the hours of ECMWF, that too, or 12 hours have passed
    done = far[1] < 6 and (h % 6 != 0 or gap is not None or near[0] <= -38 or NOW() - t > dt.timedelta(hours=12))
    return [h, *np.round(a[:2], 2).tolist(), round(float(a[2]), 1), "both" if gap is not None else "gfs", far[1], gap, bool(done)]


NOW = lambda: dt.datetime.now(UTC)


# ---------- measurements ----------
def measured():
    """Pressure at airports and buoys in the last 90 minutes: [name, lon, lat, hPa, minutes past START]."""
    out, now = [], NOW()
    try:
        s, w, n, e = AREA
        for m in http().get(f"https://aviationweather.gov/api/data/metar?format=json&hours=2&bbox={s},{w},{n},{e}", timeout=25).json():
            if None in (m.get("altim"), m.get("obsTime"), m.get("lat"), m.get("lon")):
                continue
            t = dt.datetime.fromtimestamp(m["obsTime"], UTC)
            if 900 < m["altim"] < 1060:
                out.append([(m.get("name") or m["icaoId"]).split(",")[0].replace(" Intl", "").replace(" Arpt", ""), round(m["lon"], 2), round(m["lat"], 2), m["altim"], int((t - START).total_seconds() // 60)])
    except Exception as x:
        print(f"airports: {type(x).__name__}")
    try:
        for r in csv.reader(http().get("https://www.ndbc.noaa.gov/data/latest_obs/latest_obs.txt", timeout=25).text.splitlines()):
            f = r[0].split()
            if f[0].startswith("#") or f[15] == "MM":
                continue
            la, lo, t = float(f[1]), float(f[2]), dt.datetime(*map(int, f[3:8]), tzinfo=UTC)
            if AREA[0] <= la <= AREA[2] and AREA[1] <= lo <= AREA[3] and now - t < dt.timedelta(minutes=90):
                out.append([f"Buoy {f[0]}", lo, la, float(f[15]), int((t - START).total_seconds() // 60)])
    except Exception as x:
        print(f"buoys: {type(x).__name__}")
    last = {}
    for m in sorted(out, key=lambda m: m[4]):
        last[m[0]] = m
    return sorted(last.values(), key=lambda m: m[3])


# ---------- isobars from measurements alone ----------
BOXES = ("43,-25,52,-2", "43,-2,52,13", "52,-25,66,-2", "52,-2,66,13")      # the server gives at most 400 reports at a time
ILON, ILAT = np.arange(-20, 12.01, .5), np.arange(64, 43.99, -.5)
flat = lambda lo, la: np.c_[np.asarray(lo) * np.cos(np.radians(54.5)) * 1.112, np.asarray(la) * 1.112]      # about 100 km


def airports(t):
    """The report of every airport closest to the hour t: {id: [name, lon, lat, hPa]}. They round pressure down to whole hPa, hence + 0.5."""
    got = {}

    def box(b):
        return http().get(f"https://aviationweather.gov/api/data/metar?format=json&bbox={b}&hours=1&date={t + dt.timedelta(minutes=30):%Y%m%d_%H%M}", timeout=20).json()
    with ThreadPoolExecutor(4) as ex:
        asked = [(b, ex.submit(box, b)) for b in BOXES]
    for b, r in asked:
        try:
            for m in r.result():
                if None in (m.get("altim"), m.get("obsTime"), m.get("lat"), m.get("lon")) or not 900 < m["altim"] < 1070 or (m.get("elev") or 0) > 350:
                    continue
                d = abs(m["obsTime"] - t.timestamp())
                if d <= 2100 and (m["icaoId"] not in got or d < got[m["icaoId"]][0]):
                    got[m["icaoId"]] = d, [(m.get("name") or m["icaoId"]).split(",")[0].replace(" Intl", "").replace(" Arpt", ""), round(m["lon"], 2), round(m["lat"], 2), m["altim"] + .5]
        except Exception as x:
            print(f"airports {b}: {type(x).__name__}")
    return {i: v[1] for i, v in got.items()}


def buoys():
    """The last report of every buoy, ship and platform: {hour: {id: [name, lon, lat, hPa]}}"""
    got = {}
    try:
        for r in http().get("https://www.ndbc.noaa.gov/data/latest_obs/latest_obs.txt", timeout=25).text.splitlines():
            f = r.split()
            if f[0].startswith("#") or f[15] == "MM":
                continue
            la, lo, h = float(f[1]), float(f[2]), (dt.datetime(*map(int, f[3:8]), tzinfo=UTC) - START).total_seconds() / 3600
            if 43 < la < 66 and -25 < lo < 13 and abs(h - round(h)) < .6:
                got.setdefault(round(h), {})[f[0]] = [f"Buoy {f[0]}", lo, la, float(f[15])]
    except Exception as x:
        print(f"buoys: {type(x).__name__}")
    return got


def surface(obs, near=None):
    """The smoothest surface through the measurements (a thin plate spline), without those that do not fit the others.
    -> the field on ILON x ILAT, the ids used, the usual error at a place left out, and the centre of the low if the measurements surround it"""
    ids = list(obs)
    a = np.array([obs[i][1:4] for i in ids], float)
    X, p, k = flat(a[:, 0], a[:, 1]), a[:, 2], np.ones(len(ids), bool)
    X = X + np.random.default_rng(1).normal(0, 1e-4, X.shape)      # two reports from one place
    for _ in range(5):
        H = RBFInterpolator(X[k], np.eye(k.sum()), smoothing=.2, kernel="thin_plate_spline")(X[k])
        e = (p[k] - H @ p[k]) / (1 - np.diag(H))                   # how far off it is at each place without its own report
        if np.abs(e).max() < 3:
            break
        w = np.where(k)[0]
        k[w[np.abs(e) >= max(3, .7 * np.abs(e).max())]] = False
    s = RBFInterpolator(X[k], p[k], smoothing=.2, kernel="thin_plate_spline")
    lo, la = np.meshgrid(ILON, ILAT)
    f, centre = s(flat(lo.ravel(), la.ravel())).reshape(lo.shape), None
    if near is not None:
        x, y = np.meshgrid(np.arange(near[0] - 4.5, near[0] + 4.51, .1), np.arange(near[1] - 2.7, near[1] + 2.71, .1))
        z = s(flat(x.ravel(), y.ravel())).reshape(x.shape)
        j, i = np.unravel_index(z.argmin(), z.shape)
        d = X[k] - flat(x[j, i], y[j, i])
        r = np.hypot(*d.T)
        t = np.sort(np.arctan2(*d[r < 2.5].T))
        flatland = z < z.min() + 1                                   # a broad, flat low has no certain centre
        wide = np.hypot(*(flat(x[flatland], y[flatland]) - flat(x[j, i], y[j, i])).T).max()
        if 0 < j < x.shape[0] - 1 and 0 < i < x.shape[1] - 1 and wide < 1.3 and len(t) > 3 and r.min() < 1.3 and np.diff(np.r_[t, t[0] + 2 * np.pi]).max() < np.radians(150):
            centre = [round(float(x[j, i]), 2), round(float(y[j, i]), 2), round(float(z[j, i]), 1)]
    return f, [i for i, q in zip(ids, k) if q], float(np.sqrt(np.mean(e ** 2))), centre


def isobars(out, now, low):
    """isobars.json: the measurements of every hour and the surface through them. An hour is done 2 hours later."""
    old = read(out, "isobars.json")
    names, hours = old.get("places", {}), {x["h"]: x for x in old.get("hours", [])}
    last = int(np.floor((now - START).total_seconds() / 3600 + .1))
    sea = buoys()
    for h in [h for h in range(last, max(FIRST, last - 12) - 1, -1) if not hours.get(h, {}).get("done")][:6]:
        t = START + dt.timedelta(hours=h)
        was = {i: [*names[i], v] for i, v in hours.get(h, {}).get("p", {}).items() if i in names}
        obs = {**was, **airports(t), **sea.get(h, {})}
        if len(obs) < 40:
            continue
        f, used, err, centre = surface(obs, interp([x[:4] for x in low], h))
        base = float(np.floor(max(930, f.min())))
        z = np.clip(np.round((f - base) * 4), 0, 255).astype("u1")
        hours[h] = {"h": h, "base": base, "z": base64.b64encode(z.tobytes()).decode(), "p": {i: round(obs[i][3], 1) for i in used}, "error": round(err, 1), "low": centre, "done": now - t > dt.timedelta(hours=2)}
        names.update({i: obs[i][:3] for i in used})
        print(f"isobars, hour {h}: {len(used)} of {len(obs)} measurements, error {err:.2f} hPa, centre {centre}", flush=True)
    write(out, "isobars.json", {"form": 1, "grid": [float(ILON[0]), float(ILAT[0]), .5, len(ILON), len(ILAT)], "places": names, "hours": [hours[h] for h in sorted(hours)]})


def main(out):
    now = NOW()
    old = read(out, "live.json")
    if old.get("made") and (now - dt.datetime.fromisoformat(old["made"].replace("Z", "+00:00"))).total_seconds() < EVERY * 60:
        return
    t = runs(out)
    had = read(out, "tracks.json")
    det = {}                             # the single forecast of every centre
    for d in (read(HERE, "seed", "tracks.json"), had):
        for i, r in d.get("det", {}).items():
            det.setdefault(i, {}).update(r)

    def keep():
        new = {"form": 1, "start": START.strftime("%Y-%m-%dT%H:%MZ"), "runs": t, "det": det}
        if new != read(out, "tracks.json"):
            write(out, "tracks.json", new)
    keep()
    where = guess(t)
    known = {p[0]: p for p in old.get("low", []) if p[-1]}
    end = min(LAST, int(np.ceil((now - START).total_seconds() / 3600)) + 1)
    todo = [(h, g) for h in range(FIRST, end + 1) if h not in known and (g := where(h)) is not None]

    def safe(j):
        try:
            return one(*j)
        except Exception as x:
            print(f"::warning::live, hour {j[0]}: {type(x).__name__} {x}")
    with ThreadPoolExecutor(6) as ex:
        for p in ex.map(safe, todo):
            if p:
                known[p[0]] = p
    low = [known[h] for h in sorted(known)]
    seen = [p[0] for p in low if p[1] is not None and p[5] == 0]
    drawn = old.get("chart", [])
    try:
        drawn = chart.update(drawn, START, lambda h: known[h][1:3] if h in known and known[h][1] is not None else where(h))
    except Exception as x:
        print(f"::warning::chart: {type(x).__name__} {x}")
    write(out, "live.json", {"form": 1, "made": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "start": START.strftime("%Y-%m-%dT%H:%MZ"),
                             "analysed": max(seen, default=None), "low": low, "chart": drawn, "measured": measured()})
    try:
        isobars(out, now, [p for p in low if p[1] is not None])
    except Exception as x:
        print(f"::warning::isobars: {type(x).__name__} {x}")
    try:
        det = single.update(det, now)
        keep()
    except Exception as x:
        print(f"::warning::single runs: {type(x).__name__} {x}")
    print(f"live: {len(todo)} hours read, {sum(p[1] is not None for p in low)} with the low, last analysis at hour {max(seen, default=None)}")


if __name__ == "__main__":
    main(sys.argv[1])
