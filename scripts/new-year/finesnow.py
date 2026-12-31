"""Snow on a 1 km grid over Wales, the Midlands and southern England, for every member of every ensemble that gives what it takes.
MOGREPS-UK has cells of 2 km and is only put on the grid. The others have cells of 13 to 50 km and are fitted to the height of the land:
the temperature and the share that falls as snow are moved from the height the model has there to the real height of each square.
  python finesnow.py OUT CACHE [--only ids]     reads what is new and writes OUT/snow.json and, for every update, OUT/snow-<time>.json and .bin.gz; CACHE keeps the members
  python finesnow.py OUT CACHE --asof 2026-12-29T17:00     rebuilds what it would have been then, from the runs that were out"""
import argparse, glob, gzip, io, json, os, shutil, sys
import datetime as dt
from concurrent.futures import ThreadPoolExecutor
import h5py, numpy as np
import sources as src
from sources import UTC, MODELS, UKLAT, UKLON, POOL, Missing, get, exists, fields, values

LON = np.round(np.arange(-5.6, 1.87, 0.015), 3)          # 498 wide
LAT = np.round(np.arange(53.1, 50.19, -0.01), 2)         # 292 high, north first
START, END = dt.datetime(2027, 1, 1, 0, tzinfo=UTC), dt.datetime(2027, 1, 2, 6, tzinfo=UTC)
HOURS = int((END - START).total_seconds() // 3600)
HEIGHT = np.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), "height.npz"))["m"].astype("f4")      # mean height of each square, m

# Learned from 2.2 million hours of MOGREPS-UK over this area (runs of 29 and 30 December 2026), by wet-bulb temperature at 1.5 m:
WET = np.arange(-1, 3.01, 0.25)
SHARE = np.array([.87, .87, .85, .83, .73, .49, .34, .23, .15, .09, .06, .04, .02, .01, .01, .005, 0])        # of the water that falls as snow
WET2 = np.arange(-2, 1.01, 0.25)
LIES = np.array([.90, .89, .87, .85, .80, .75, .70, .68, .54, .19, .09, .06, .04])                            # of that snow that stays on the ground
LAPSE = 0.006                                                                                                  # wet-bulb degrees for each metre


def wetbulb(t, rh):
    """Stull (2011), degrees C and percent."""
    r = np.clip(rh, 5, 100)
    return t * np.arctan(.151977 * (r + 8.313659) ** .5) + np.arctan(t + r) - np.arctan(r - 1.676331) + .00391838 * r ** 1.5 * np.arctan(.023101 * r) - 4.686035


def humidity(t, d):
    e = lambda x: np.exp(17.625 * x / (243.04 + x))
    return 100 * e(d) / e(t)


def onto(lats, lons, a):
    """[..., y, x] on a regular grid with north first -> the 1 km grid."""
    y = (lats[0] - LAT) / (lats[0] - lats[1]); x = (LON - lons[0]) / (lons[1] - lons[0])
    j, i = y.astype(int), x.astype(int); v, u = (y - j)[:, None].astype("f4"), (x - i)[None].astype("f4")
    g = lambda b, c: a[..., (j + b)[:, None], (i + c)[None]]
    return (1 - v) * ((1 - u) * g(0, 0) + u * g(0, 1)) + v * ((1 - u) * g(1, 0) + u * g(1, 1))


def split(lats, lons, water, share, wet, up):
    """Snow that falls and snow that lies, mm of water on the 1 km grid, for one step. share is the model's own part of snow, or None."""
    w = wet
    if share is not None:          # the model knows its own air better than two metres above ground does: at its own height, its own share holds
        own = np.interp(-np.clip(share, 0, .87), -SHARE, WET)
        w = np.where(share > .83, np.minimum(wet, -.25), np.where(share < .02, np.maximum(wet, 2), own))
        w = np.where(water > .1, w, wet)
    at = onto(lats, lons, w + LAPSE * up) - LAPSE * HEIGHT
    fall = np.maximum(onto(lats, lons, water), 0) * np.interp(at, WET, SHARE)
    return fall.astype("f4"), (fall * np.interp(at, WET2, LIES)).astype("f4")


# ---------- the 2 km ensemble ----------
class MogrepsUk:
    id, name = "mogrepsuk", "Met Office MOGREPS-UK"
    BASE = "https://met-office-uk-ensemble-model-data.s3.eu-west-2.amazonaws.com/uk-ensemble/"
    RUNS = 12            # hourly runs of 3 members each

    def url(self, run, when, what):
        return f"{self.BASE}{run:%Y/%m/%d/T%H%MZ}/{when:%Y%m%dT%H%MZ}-PT{int((when - run).total_seconds() // 3600):04d}H00M-{what}.nc"

    def newest(self, now):
        c = min(now, START).replace(minute=0, second=0, microsecond=0)
        for k in range(1, 12):
            r = c - dt.timedelta(hours=k)
            if all(exists(self.url(r, END + dt.timedelta(hours=x), "snowfall_accumulation-PT01H")) for x in (0, 1)):
                return r

    def grid(self):
        if not hasattr(self, "at"):
            x, y = laea(*np.meshgrid(LON, LAT)); fx, fy = (x + 1158000) / 2000, (y + 1036000) / 2000
            x0, y0 = int(fx.min()) - 1, int(fy.min()) - 1
            self.cut = (slice(None), slice(y0, int(fy.max()) + 3), slice(x0, int(fx.max()) + 3)); self.at = fx - x0, fy - y0
        return self.at

    def onto(self, a):
        x, y = self.grid(); i, j = x.astype(int), y.astype(int); u, v = x - i, y - j
        return ((1 - v) * ((1 - u) * a[..., j, i] + u * a[..., j, i + 1]) + v * ((1 - u) * a[..., j + 1, i] + u * a[..., j + 1, i + 1])).astype("f4")

    def read(self, run, when, what):
        self.grid()
        with h5py.File(io.BytesIO(get(self.url(run, when, what)))) as f:
            v = next(f[k] for k in f if getattr(f[k], "ndim", 0) == 3)
            return f["realization"][:].tolist(), np.nan_to_num(v[self.cut]) * 1000

    def build(self, run):
        times = [START + dt.timedelta(hours=h) for h in range(HOURS + 1)]
        fall = list(POOL.map(lambda t: self.read(run, t, "snowfall_accumulation-PT01H"), times[1:]))
        lie = list(POOL.map(lambda t: self.read(run, t, "snow_depth_water_equivalent")[1], times))
        steps = np.stack([sum(x[1] for x in fall[h:h + 3]) for h in range(0, HOURS, 3)], 1)
        lying = np.maximum(np.max(lie[1:], 0) - lie[0], 0)
        return fall[0][0], self.onto(steps.sum(1)), self.onto(lying), np.stack([self.onto(steps[:, k]) for k in range(steps.shape[1])], 1)


def laea(lon, lat, lon0=-2.5, lat0=54.9, a=6378137., b=6356752.31414036):
    e2 = 1 - b * b / a / a; e = e2 ** .5; r = np.pi / 180; p, l, p0 = lat * r, (lon - lon0) * r, lat0 * r
    q = lambda x: (1 - e2) * (np.sin(x) / (1 - e2 * np.sin(x) ** 2) - np.log((1 - e * np.sin(x)) / (1 + e * np.sin(x))) / (2 * e))
    qp = q(np.pi / 2); be, b0 = np.arcsin(q(p) / qp), np.arcsin(q(p0) / qp); R = a * (qp / 2) ** .5
    D = a * np.cos(p0) / (1 - e2 * np.sin(p0) ** 2) ** .5 / (R * np.cos(b0))
    B = R * (2 / (1 + np.sin(b0) * np.sin(be) + np.cos(b0) * np.cos(be) * np.cos(l))) ** .5
    return B * D * np.cos(be) * np.sin(l), B / D * (np.cos(b0) * np.sin(be) - np.sin(b0) * np.cos(be) * np.cos(l))


# ---------- the others: water (mm in the step), its part of snow, temperature (C), relative humidity, height of the model's land ----------
class Fitted:
    lats, lons, step, middle = UKLAT, UKLON, 3, False      # middle: temperatures are there halfway through a step too

    def __init__(self, id, name=None):
        self.m = MODELS.get(id); self.id, self.name = id, name or self.m.name

    def last(self, run):
        return self.m.reach(run)

    def ready(self, run, h):
        return self.m.ready(run, h)

    def newest(self, now):
        """The newest run that is there up to END. Runs of the day itself are not used: they start too late."""
        every = getattr(self.m, "every", 6) if self.m else 6
        c = min(now, START - dt.timedelta(hours=6)).replace(minute=0, second=0, microsecond=0); c -= dt.timedelta(hours=c.hour % every)
        for _ in range(6):
            h = -int(-(END - c).total_seconds() // 3600 // 6) * 6
            if h <= self.last(c) and self.ready(c, h):
                return c
            c -= dt.timedelta(hours=every)

    def members(self):
        return self.m.members

    def each(self, f):
        """f(member) for every member, side by side; None where a file cannot be read."""
        def one(m):
            try:
                return f(m)
            except (Missing, RuntimeError) as e:
                print(f"{self.id} {m}: {type(e).__name__} {str(e)[:90]}", flush=True)
        return list(POOL.map(one, self.members()))

    def height(self, sp, msl, t):
        """From the pressure at the ground and at sea level."""
        return (t + 273.15) / .0065 * ((msl / sp) ** .190263 - 1)

    def build(self, run):
        h0 = int((START - run).total_seconds() // 3600); hs = list(range(h0, h0 + HOURS + 1, self.step))
        n, up = len(self.members()), self.land(run, hs[len(hs) // 2])
        fall, lie, part = np.zeros((n, len(LAT), len(LON)), "f4"), np.zeros((n, len(LAT), len(LON)), "f4"), []
        last = self.air(run, hs[0])
        for a, b in zip(hs, hs[1:]):
            water, share, air = *self.water(run, a, b), self.air(run, b)
            wet = (wetbulb(*last) + wetbulb(*air)) / 2; last = air
            if self.middle:
                wet = (wet + wetbulb(*self.air(run, (a + b) // 2))) / 2
            got = list(POOL.map(lambda i: split(self.lats, self.lons, water[i], None if share is None else share[i], wet[i], up), range(n)))
            now = np.stack([x[0] for x in got]); fall += now; lie += np.stack([x[1] for x in got])
            part += [now] if self.step == 3 else [now / 2, now / 2]
        ok = [i for i in range(n) if np.isfinite(fall[i]).all()]
        if len(ok) < .8 * n:
            raise RuntimeError(f"{self.id}: only {len(ok)} of {n} members could be read")
        return [self.members()[i] for i in ok], fall[ok], lie[ok], np.stack(part, 1)[ok]

    def stack(self, got):
        shape = next(np.shape(g) for g in got if g is not None)
        return np.stack([np.full(shape, np.nan, "f4") if g is None else np.asarray(g, "f4") for g in got])

    def water(self, run, a, b):
        w = self.m.amount(run, a, b, "rain"); s = self.m.amount(run, a, b, "snow")
        return w, np.clip(s / np.maximum(w, .05), 0, 1)


class FitEcmwf(Fitted):
    def pair(self, run, h, p, q):
        return self.stack(self.each(lambda m: np.stack([self.m.raw(run, h, m, p, True), self.m.raw(run, h, m, q, True)])))

    def air(self, run, h):
        x = self.pair(run, h, "2t", "2d") - 273.15
        return x[:, 0], humidity(x[:, 0], x[:, 1])

    def land(self, run, h):
        x, t = self.pair(run, h, "sp", "msl"), self.air(run, h)[0]
        return np.nanmean(self.height(x[:, 0], x[:, 1], t), 0)


class FitGefs(Fitted):
    def air(self, run, h):
        x = self.stack(self.each(lambda m: np.stack([self.m.raw(run, h, m, v, "2 m above ground", True) for v in ("TMP", "RH")])))
        return x[:, 0] - 273.15, x[:, 1]

    def land(self, run, h):
        x = self.stack(self.each(lambda m: np.stack([self.m.raw(run, h, m, "PRES", "surface", True), self.m.raw(run, h, m, "PRMSL", "mean sea level", True)])))
        return np.nanmean(self.height(x[:, 0], x[:, 1], self.air(run, h)[0]), 0)


class FitMogreps(Fitted):
    def air(self, run, h):
        t, d = POOL.map(lambda w: self.m.raw(run, h, w, True)[0] - 273.15, ("temperature_at_screen_level", "temperature_of_dew_point_at_screen_level"))
        return t, humidity(t, d)

    def land(self, run, h):
        s, m = POOL.map(lambda w: self.m.raw(run, h, w, True)[0], ("pressure_at_surface", "pressure_at_mean_sea_level"))
        return np.nanmean(self.height(s, m, self.air(run, h)[0]), 0)


class FitGeps(Fitted):
    def air(self, run, h):
        t, r = POOL.map(lambda w: self.m.raw(run, h, w, True), ("TMP_TGL_2m", "RH_TGL_2m"))
        return t - 273.15, r

    def land(self, run, h):
        s, m = POOL.map(lambda w: self.m.raw(run, h, w, True), ("PRES_SFC_0", "PRMSL_MSL_0"))
        return np.nanmean(self.height(s, m, self.air(run, h)[0]), 0)


class FitIcon(Fitted):
    """ICON-EU-EPS: 13 km, on its own triangles, without humidity near the ground: 95 percent, as is usual while it rains or snows."""
    lats, lons, step, middle = np.arange(53.5, 49.9, -.125), np.arange(-6, 2.26, .125), 6, True

    def __init__(self):
        self.id, self.name, self.at, self.m = "iconeu", "DWD ICON-EU-EPS", None, None

    def members(self):
        return list(range(1, 41))

    def url(self, run, h, m, what):
        return f"https://opendata.dwd.de/weather/nwp/v1/m/icon-eu-eps/p/{what}/r/{run:%Y-%m-%dT%H}%3A00/e/{m:02d}/s/PT{h:03d}H00M.grib2"

    def last(self, run):
        return 120

    def ready(self, run, h):
        return all(exists(self.url(run, h, m, x)) for m in (1, 40) for x in ("T_2M", "TOT_PREC", "SNOW_GSP", "SNOW_CON"))

    def raw(self, run, h, m, what):
        if self.at is None:
            from scipy.spatial import Delaunay
            la, lo, up = (values(get(self.url(run, 0, 1, x))) for x in ("CLAT", "CLON", "HSURF"))
            if np.abs(la).max() < 2:
                la, lo = np.degrees(la), np.degrees(lo)
            lo = (lo + 180) % 360 - 180; near = np.flatnonzero((la > 48) & (la < 55.5) & (lo > -9) & (lo < 5))
            tri = Delaunay(np.c_[lo[near], la[near]]); q = np.stack(np.meshgrid(self.lons, self.lats), -1).reshape(-1, 2)
            s = tri.find_simplex(q); t = tri.transform[s]; b = np.einsum("ijk,ik->ij", t[:, :2], q - t[:, 2])
            self.at = near[tri.simplices[s]], np.c_[b, 1 - b.sum(1)]; self.up = self.put(up)
        return self.put(values(get(self.url(run, h, m, what))))

    def put(self, v):
        return (v[self.at[0]] * self.at[1]).sum(1).reshape(len(self.lats), len(self.lons)).astype("f4")

    def land(self, run, h):
        self.raw(run, h, 1, "T_2M"); return self.up

    def air(self, run, h):
        t = self.stack(self.each(lambda m: self.raw(run, h, m, "T_2M"))) - 273.15
        return t, np.full_like(t, 95)

    def sums(self, run, h):
        if h not in self.kept:
            self.kept[h] = self.stack(self.each(lambda m: np.stack([self.raw(run, h, m, "TOT_PREC"), self.raw(run, h, m, "SNOW_GSP") + self.raw(run, h, m, "SNOW_CON")])))
        return self.kept[h]

    def build(self, run):
        self.kept = {}; return super().build(run)

    def water(self, run, a, b):
        x = np.maximum(self.sums(run, b) - (self.sums(run, a) if a > 0 else 0), 0); self.kept = {b: self.kept[b]}
        return x[:, 0], np.clip(x[:, 1] / np.maximum(x[:, 0], .05), 0, 1)


def models():
    aifs = FitEcmwf("aifs"); aifs.step = 6
    return [MogrepsUk(), FitIcon(), FitEcmwf("ifs"), aifs, FitMogreps("mogreps"), FitGefs("gefs"), FitGeps("geps")]


# ---------- the two routes ----------
M4 = np.array([(-4.07, 51.75), (-4.0, 51.67), (-3.78, 51.59), (-3.55, 51.53), (-3.25, 51.54), (-3.0, 51.60), (-2.70, 51.57), (-2.55, 51.54), (-2.35, 51.51),
               (-2.12, 51.51), (-1.72, 51.53), (-1.31, 51.45), (-0.97, 51.42), (-0.60, 51.495), (-0.28, 51.49)])
GX, GY = np.meshgrid(LON, LAT)
LAND = HEIGHT > 0
ROAD = np.interp(LON, M4[:, 0], M4[:, 1])[None]
near = lambda lon, lat, km: np.hypot((GX - lon) * 69.3, (GY - lat) * 111.2) < km
BAND = (np.abs(GY - ROAD) * 111.2 < 15) & (GX > -3) & (GX < M4[-1, 0]) & LAND                     # along the M4, from Newport to London
NORTH = (GY > ROAD) & (GY < ROAD + .6) & (GX > -4) & (GX < M4[-1, 0]) & LAND
PLACES = [("Swansea", -3.94, 51.62), ("Cardiff", -3.18, 51.48), ("Newport", -3.0, 51.585), ("Bristol", -2.6, 51.455), ("Bath", -2.36, 51.38), ("Chippenham", -2.12, 51.46), ("Swindon", -1.78, 51.56),
          ("Reading", -0.97, 51.455), ("London", -0.12, 51.5), ("Merthyr Tydfil", -3.38, 51.75), ("Brecon", -3.39, 51.95), ("Hereford", -2.72, 52.06), ("Gloucester", -2.24, 51.865), ("Cheltenham", -2.08, 51.9),
          ("Stow-on-the-Wold", -1.72, 51.93), ("Oxford", -1.26, 51.75), ("Birmingham", -1.9, 52.48), ("Luton", -0.42, 51.88), ("Cambridge", 0.12, 52.2), ("Norwich", 1.29, 52.63), ("Ipswich", 1.15, 52.06),
          ("Salisbury", -1.8, 51.07), ("Guildford", -0.57, 51.24), ("Maidstone", 0.52, 51.27), ("Canterbury", 1.08, 51.28)]      # along the M4, then north of it, then south
SPOT = [near(lon, lat, 2.2) for _, lon, lat in PLACES]
IDS = ("one", "mid", "two", "none")
SNOWY = IDS[:3]
FORM = 4          # of snow.json and the kept members; v3/new-year-snow.js reads only this one


def routes(fall):
    """By the part of the land within 15 km of the M4 on which 1 cm of snow or more falls. two: 60 percent or more. mid: 20 to 60 percent.
    one: less, but it falls on a quarter or more of the 65 km north of the M4. none: neither."""
    band, north = (fall[:, BAND] >= 1).mean(1), (fall[:, NORTH] >= 1).mean(1)
    return np.where(band >= .6, 2, np.where(band >= .2, 1, np.where(north >= .25, 0, 3)))


def median(x, w):
    o = np.argsort(x, 0); k = (np.cumsum(w[o], 0) >= w.sum() / 2).argmax(0)
    return np.take_along_axis(np.take_along_axis(x, o, 0), k[None], 0)[0]


def whole(v):
    """Whole percents that add up to 100."""
    v = np.array(v) * 100; f = np.floor(v).astype(int)
    for i in np.argsort(f - v)[:100 - f.sum()]:
        f[i] += 1
    return f.tolist()


def tracks(out, sets, route):
    """The mean path of the low on each route, from the members whose tracks build.py has from the same run."""
    got = {k: {} for k in range(len(SNOWY))}; cross = {k: [] for k in got}
    for s, r in zip(sets, route):
        try:
            d = json.load(open(os.path.join(out, "models", f"{s['id']}.json")))
        except FileNotFoundError:
            continue
        if d["run"] != s["run"]:
            continue
        by = {m["m"]: m for m in d["members"]}
        for m, k in zip(s["m"].tolist(), r):
            if k in got and m in by and by[m]["t"]:
                for h, lon, lat, p in by[m]["t"]:
                    got[k].setdefault(h, []).append((lon, lat, p))
                if by[m]["c"]:
                    cross[k].append(by[m]["c"][1])
    line = {k: [[h, *(round(float(x), 2) for x in np.mean(v, 0))] for h, v in sorted(got[k].items()) if len(v) >= 5 and len(v) >= .5 * max(map(len, got[k].values()))] for k in got}
    return line, {k: (round(float(np.median(v)), 2), len(v)) if v else None for k, v in cross.items()}


def typical(fall, w):
    """The forecast that the others look most like: the smallest average difference in depth, on a log scale in 5 km blocks of land.
    Also the part of the land, in percent, on which another forecast agrees with it on whether 1 cm falls, on average."""
    ny, nx = (n // 5 * 5 for n in LAND.shape); block = lambda a: a[..., :ny, :nx].reshape(*a.shape[:-2], ny // 5, 5, nx // 5, 5).mean((-3, -1))
    on = block(LAND.astype("f4")) >= .5; d = np.stack([block(np.log2(1 + x))[on] for x in fall])
    i = int(np.argmin([np.average(np.abs(d - x).mean(1), weights=w) for x in d]))
    if len(d) < 2:
        return i, 100
    same = ((fall[:, LAND] >= 1) == (fall[i][LAND] >= 1)).mean(1); u = w.copy(); u[i] = 0
    return i, round(100 * float(np.average(same, weights=u)))


def publish(out, sets, now):
    fall, lie = (np.concatenate([s[k] for s in sets]).astype("f4") for k in ("fall", "lie"))
    spot = np.concatenate([s["spot"] for s in sets]).astype("f4"); n = [len(s["m"]) for s in sets]
    w = np.concatenate([np.full(k, 1 / k / len(sets)) for k in n]); route = routes(fall); cut = np.cumsum(n)[:-1]
    line, cross = tracks(out, sets, np.split(route, cut))
    blob, layers = b"", []
    for g, on in (*((g, route == k) for k, g in enumerate(SNOWY)), ("all", route >= 0)):
        if on.sum() < 5:
            continue
        for kind, x in (("fall", fall[on]), ("lie", lie[on])):
            for what, a in (("likely", np.minimum(median(x, w[on]) * 10, 255)), *((f"over{c}", np.average(x >= c, 0, weights=w[on]) * 100) for c in (1, 5))):
                blob += np.round(a).astype("u1").tobytes(); layers.append(f"{g}-{kind}-{what}")
    odds = whole([float(w[route == k].sum()) for k in range(len(IDS))])
    lead = max(range(len(SNOWY)), key=lambda k: (odds[k], w[route == k].sum())); best = None      # the forecast: the typical member of the most likely snowy route
    if (route == lead).sum() >= 5:
        among = np.flatnonzero(route == lead); i, agree = typical(fall[among], w[among]); i = int(among[i]); s = int(np.searchsorted(cut, i, side="right")); j = i - (int(cut[s - 1]) if s else 0)
        best = {"at": i, "route": SNOWY[lead], "id": sets[s]["id"], "name": sets[s]["name"], "m": int(sets[s]["m"][j]), "agree": agree}
        for kind, x in (("fall", fall[i]), ("lie", lie[i])):
            blob += np.round(np.minimum(x * 10, 255)).astype("u1").tobytes(); layers.append(f"best-{kind}-likely")
        try:
            d = json.load(open(os.path.join(out, "models", f"{best['id']}.json"))); t = next((m["t"] for m in d["members"] if m["m"] == best["m"] and d["run"] == sets[s]["run"]), None)
        except FileNotFoundError:
            t = None
        best["track"] = [[h, round(float(lon), 2), round(float(lat), 2), round(float(p), 1)] for h, lon, lat, p in t] if t else None
    blob += np.clip(np.round(HEIGHT / 4), 0, 255).astype("u1").tobytes(); layers.append("height")
    def when(on):          # the hours in which the middle 80 percent of the snow on low ground falls
        c = np.average(spot[on].sum(1), 0, weights=w[on]).cumsum() if np.ndim(on) else spot[on].sum(0).cumsum()
        return [int(3 * np.searchsorted(c, .1 * c[-1])), int(3 * np.searchsorted(c, .9 * c[-1]) + 3)] if c[-1] > 0 else None
    q = lambda x, on: [round(float(v), 1) for v in np.quantile(np.repeat(x[on], np.maximum(1, np.round(w[on] * 2e3)).astype(int)), (.1, .5, .9))]
    places = []
    for (name, lon, lat), at in zip(PLACES, SPOT):
        f, l = fall[:, at].mean(1), lie[:, at].mean(1); p = lambda x, on, c: round(100 * float(np.average(x[on] >= c, weights=w[on])))
        places.append({"name": name, "at": [lon, lat], "up": int(HEIGHT[at].mean()),      # each group and kind: low, middle and high amount in cm, chance of 1 and of 5 cm
                       **{g: {n: [q(x, on), p(x, on, 1), p(x, on, 5)] for n, x in (("fall", f), ("lie", l))} for g, on in (*((g, route == k) for k, g in enumerate(SNOWY)), ("all", route >= 0)) if on.sum() >= 5}})
        if best:           # the amount in that forecast, between the low and high ones of its route
            r = places[-1][best["route"]]; v = {n: round(float(x[best["at"]]), 1) for n, x in (("fall", f), ("lie", l))}
            places[-1]["best"] = {n: [[min(r[n][0][0], v[n]), v[n], max(r[n][0][2], v[n])]] for n in v}
    if best:
        best["when"] = when(best.pop("at"))
    name = f"snow-{now:%Y%m%d%H%M%S}.bin.gz"
    with open(os.path.join(out, name), "wb") as f:
        f.write(gzip.compress(blob, 9, mtime=0))
    share = lambda r, u: [float(u[r == k].sum() / u.sum()) for k in range(len(IDS))]
    page = {"form": FORM, "made": f"{now:%Y-%m-%dT%H:%MZ}", "start": f"{START:%Y-%m-%dT%H:%MZ}", "end": f"{END:%Y-%m-%dT%H:%MZ}", "file": name, "layers": layers, "grid": [float(LON[0]), float(LAT[0]), .015, .01, len(LON), len(LAT)],
            "odds": dict(zip(IDS, whole(share(route, w)))), "count": {g: int((route == k).sum()) for k, g in enumerate(IDS)}, "members": len(route), "m4": M4.tolist(), "places": places,
            "when": {g: when(route == k) for k, g in enumerate(SNOWY) if (route == k).sum() >= 5}, "track": {g: line[k] for k, g in enumerate(SNOWY)}, "cross": {g: cross[k] for k, g in enumerate(SNOWY)},
            "models": [{"id": s["id"], "name": s["name"], "run": s["run"], "n": len(s["m"]), "share": dict(zip(IDS, whole(share(r, np.ones(len(r))))))} for s, r in zip(sets, np.split(route, cut))]}
    if best:
        page["best"] = best; print("snow forecast:", best["route"], best["name"], best["m"], f"agrees on {best['agree']}%")
    print("snow", page["odds"], page["count"], "of", page["members"], [(m["id"], m["n"]) for m in page["models"]], f"{len(blob) >> 10} kB", flush=True)
    return page


SEED = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "v3", "data", "new-year")      # the page's own copies; the rebuilt ones are from before it had this section
note = lambda d: {"made": d["made"], "file": d["file"].replace(".bin.gz", ".json"), "odds": d["odds"], "models": len(d["models"]), **({"rebuilt": 1} if d.get("rebuilt") else {})}


def read(*path):
    try:
        with open(os.path.join(*path)) as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def write(d, *path):
    with open(os.path.join(*path), "w") as f:
        json.dump(d, f, separators=(",", ":"))


def shelve(out, page):
    """snow.json is the newest update with a list of all of them; each also keeps its own two files, for the page to go back to."""
    old = read(out, "snow.json"); old = old if old.get("form") == FORM else {}
    kept = {v["made"]: v for v in old.pop("versions", [])}
    for d in [old] * (bool(old) and old["made"] not in kept) + [page] * (page["made"] not in kept):
        write(d, out, note(d)["file"]); kept[d["made"]] = note(d)
    for f in glob.glob(os.path.join(SEED, "snow-*.json")):
        d = read(f)
        if d["form"] == FORM and d.get("rebuilt") and d["made"] not in kept:
            shutil.copy(f, out); shutil.copy(os.path.join(SEED, d["file"]), out); kept[d["made"]] = note(d)
    versions = [kept[k] for k in sorted(kept)][-80:]; stay = {v["file"][:-5] for v in versions}
    for f in glob.glob(os.path.join(out, "snow-*")):
        if os.path.basename(f).split(".")[0] not in stay:
            os.remove(f)
    write({**page, "versions": versions}, out, "snow.json")
    print("snow updates kept:", len(versions), flush=True)


def main():
    a = argparse.ArgumentParser(); a.add_argument("out"); a.add_argument("cache"); a.add_argument("--only", default=""); a.add_argument("--asof"); a = a.parse_args()
    now, new = dt.datetime.now(UTC), 0; a.cache = os.path.join(a.cache, str(FORM)); os.makedirs(a.cache, exist_ok=True)      # new code never reads old members
    # how many hours after its time a run is out, for --asof
    lag = {"mogrepsuk": 2, "iconeu": 4, "ifs": 8, "aifs": 8, "mogreps": 8, "gefs": 6, "geps": 7}
    if a.asof:
        now = dt.datetime.fromisoformat(a.asof).replace(tzinfo=UTC)
    until = lambda model: now - dt.timedelta(hours=lag[model.id]) if a.asof else now
    def keep(model, run, got):
        m, fall, lie, part = got
        f = os.path.join(a.cache, f"{model.id}-{run:%d%H}.npz")
        np.savez(f + ".tmp.npz", m=np.array(m), fall=fall.astype("f2"), lie=lie.astype("f2"), spot=np.stack([part[:, :, at].mean(2) for at in SPOT], 1).astype("f2")); os.replace(f + ".tmp.npz", f)
        print(f"snow {model.id} {run:%d %b %Hz}: {len(m)} members", flush=True)
    for model in models():
        if a.only and model.id not in a.only.split(","):
            continue
        try:
            top = model.newest(until(model)); runs = [] if top is None else [top - dt.timedelta(hours=k) for k in range(getattr(model, "RUNS", 1))]
            for run in runs:
                if not os.path.exists(os.path.join(a.cache, f"{model.id}-{run:%d%H}.npz")):
                    keep(model, run, model.build(run)); new += 1
            for f in glob.glob(os.path.join(a.cache, f"{model.id}-*.npz")) if runs and not a.asof else []:
                if f[-8:-4] not in {f"{r:%d%H}" for r in runs}:
                    os.remove(f)
        except Exception as e:
            print(f"::warning::snow {model.id}: {type(e).__name__} {e}", flush=True)
    if a.only and a.asof:
        return
    old = read(a.out, "snow.json"); old = old if old.get("form") == FORM else {}
    if not new and old:
        shelve(a.out, {k: v for k, v in old.items() if k != "versions"}); return
    sets = []
    for model in models():
        fs = sorted(glob.glob(os.path.join(a.cache, f"{model.id}-*.npz")), key=lambda f: f[-8:-4])
        if a.asof:
            fs = [f for f in fs if f[-8:-4] <= f"{until(model):%d%H}"][-getattr(model, "RUNS", 1):]
        if fs:
            d = [np.load(f) for f in fs]; r = fs[-1][-8:-4]
            sets.append({"id": model.id, "name": model.name, "run": f"2026-12-{r[:2]}T{r[2:]}:00Z", **{k: np.concatenate([x[k] for x in d]) for k in ("m", "fall", "lie", "spot")}})
    # a job starts without members: if a centre is down just then, the last file with more ensembles stays for up to 6 hours
    fresh = old and now - dt.datetime.fromisoformat(old["made"].replace("Z", "+00:00")) < dt.timedelta(hours=6)
    if len(sets) < 4 or fresh and len(sets) < len(old["models"]):
        print(f"::warning::snow: only {len(sets)} ensembles, nothing published"); return
    runs = lambda models: [(m["id"], m["run"], m["n"]) for m in models]
    if old and runs(old["models"]) == [(x["id"], x["run"], len(x["m"])) for x in sets]:
        shelve(a.out, {k: v for k, v in old.items() if k != "versions"}); return      # a new job read the same runs again
    page = publish(a.out, sets, now)
    if a.asof:
        write({**page, "rebuilt": 1}, a.out, page["file"].replace(".bin.gz", ".json"))
    else:
        shelve(a.out, page)


if __name__ == "__main__":
    main()
    if "--asof" not in sys.argv:
        try:
            import members; members.main(*sys.argv[1:3])      # the page with every member; it must not stop the snow maps
        except Exception as e:
            print(f"::warning::members: {type(e).__name__} {e}", flush=True)
