"""Where each ensemble's files are, and how to read one field of one member for one hour. Every source is open data and needs no key.
Every reader returns the field on the page's own grid (GRID), so nothing after this file has to know which model a field came from."""
import io, json, threading, time
import datetime as dt
from concurrent.futures import ThreadPoolExecutor
import numpy as np, requests, eccodes

UTC = dt.timezone.utc
LON = np.arange(-40, 20.01, 0.5)          # 121 wide
LAT = np.arange(68, 39.99, -0.5)          # 57 high, north first
UKLON = np.arange(-11, 3.01, 0.25)        # finer grid over the UK and Ireland for gusts, rain and snow
UKLAT = np.arange(61, 48.99, -0.25)

_local = threading.local()


def http():
    if not hasattr(_local, "s"):
        _local.s = requests.Session()
        _local.s.headers["User-Agent"] = "new-year-ensembles/1.0"
    return _local.s


class Missing(Exception):
    """The file is not there (yet)."""


def get(url, start=None, length=None, tries=7):
    h = {} if start is None else {"Range": f"bytes={start}-{'' if length is None else start + length - 1}"}
    why = ""
    for k in range(tries):
        try:
            r = http().get(url, headers=h, timeout=60)
            if r.status_code in (404, 416) or r.status_code == 403 and "nomads" not in url:      # there 403 means: too fast
                raise Missing(url)
            if r.status_code in (200, 206):
                if start is not None and r.status_code == 200:
                    return r.content[start:None if length is None else start + length]
                if length is None or len(r.content) == length:
                    return r.content
                why = "short answer"
            else:
                why = f"HTTP {r.status_code}"
        except requests.RequestException as e:
            why = type(e).__name__
        time.sleep(min(20, 0.6 * 2 ** k) * (0.6 + 0.8 * np.random.rand()))
    raise RuntimeError(f"{why}: {url}")


def exists(url):
    for k in range(5):
        try:
            r = http().head(url, timeout=20, allow_redirects=True)
            if r.status_code in (200, 403, 404):
                return r.status_code == 200
        except requests.RequestException:
            pass
        time.sleep(0.5 * 2 ** k)
    return False


# ---------- grids ----------
def bilinear(lat0, dlat, lon0, dlon, a, lats, lons, wrap):
    """a[y, x] on a regular grid -> the points lats x lons."""
    y = np.clip((lats - lat0) / dlat, 0, a.shape[0] - 1)
    x = (lons - lon0) / dlon
    if wrap:
        x = x % (360 / abs(dlon))
        a = np.concatenate([a, a[:, :1]], 1)
    x = np.clip(x, 0, a.shape[1] - 1)
    y0 = np.minimum(y.astype(int), a.shape[0] - 2); x0 = np.minimum(x.astype(int), a.shape[1] - 2)
    fy = (y - y0)[:, None]; fx = (x - x0)[None]
    g = lambda i, j: a[np.ix_(y0 + i, x0 + j)]
    return ((1 - fy) * ((1 - fx) * g(0, 0) + fx * g(0, 1)) + fy * ((1 - fx) * g(1, 0) + fx * g(1, 1))).astype("f4")


def both(lat0, dlat, lon0, dlon, a, uk):
    return bilinear(lat0, dlat, lon0, dlon, a, UKLAT if uk else LAT, UKLON if uk else LON, abs(a.shape[1] * dlon) > 359)


def values(data):
    h = eccodes.codes_new_from_message(data)
    try:
        return eccodes.codes_get_values(h)
    finally:
        eccodes.codes_release(h)


def grib(data, uk, key=None):
    """One message on the page's grid; with key, also that number of the message."""
    h = eccodes.codes_new_from_message(data)
    try:
        nx, ny = eccodes.codes_get(h, "Ni"), eccodes.codes_get(h, "Nj")
        v = eccodes.codes_get_values(h)
        if eccodes.codes_get(h, "bitmapPresent"):
            v = np.where(v == eccodes.codes_get(h, "missingValue"), 0, v)
        lat0, lat1 = eccodes.codes_get(h, "latitudeOfFirstGridPointInDegrees"), eccodes.codes_get(h, "latitudeOfLastGridPointInDegrees")
        lon0 = eccodes.codes_get(h, "longitudeOfFirstGridPointInDegrees")
        a = both(lat0, (lat1 - lat0) / (ny - 1), lon0, eccodes.codes_get(h, "iDirectionIncrementInDegrees"), v.reshape(ny, nx), uk)
        return a if key is None else (a, eccodes.codes_get(h, key))
    finally:
        eccodes.codes_release(h)


# ---------- the models ----------
# field names used everywhere: msl (hPa), gust (mph, highest of the last hours), u and v (mph), rain and snow (mm of water since the frame before)
MPH = 2.236936


class Model:
    every = 6            # hours between runs
    late = 8             # usual hours from run time to complete files
    slow = 0             # and this much more for the 06 and 18 UTC runs
    gusts = True
    falls = ("rain", "snow")
    step = 3             # hours between maps
    longest = 240        # last hour of a run that is read
    _totals = {}

    def reach(self, run):
        """The last hour of this run."""
        return self.longest

    def ready(self, run, h):
        raise NotImplementedError

    def field(self, run, h, m, name):
        """One field of one member: msl, gust, u, v, rain or snow."""
        raise NotImplementedError

    def total(self, run, h, name, members):
        """Since the start of the run. Kept, because one window ends where the next one starts."""
        key = (self.id, run, h, name, str(members))
        if key not in self._totals:
            self._totals[key] = fields(self, run, h, name, members)
        return self._totals[key]


class Ecmwf(Model):
    HOSTS = ("https://storage.googleapis.com/ecmwf-open-data", "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com")   # ECMWF's own copies; the second one refuses many requests
    _index = {}
    _lock = threading.Lock()

    def path(self, run, h, kind):
        return f"/{run:%Y%m%d/%Hz}/{self.sys}/0p25/{self.stream(run, kind)}/{run:%Y%m%d%H}0000-{h}h-{self.stream(run, kind)}-{kind}"

    def fetch(self, path, *a):
        for i, host in enumerate(self.HOSTS):
            try:
                return get(host + path, *a, tries=4 if i == 0 else 6)
            except Missing:
                if i:
                    raise
            except RuntimeError:
                if i:
                    raise

    def index(self, run, h, kind):
        key = (self.sys, run, h, kind)
        with self._lock:
            lock = self._index.setdefault(("lock",) + key, threading.Lock())
        with lock:
            if key not in self._index:
                rows = [json.loads(x) for x in self.fetch(self.path(run, h, kind) + ".index").decode().splitlines() if x]
                self._index[key] = {(int(r.get("number") or 0), r["param"]): (r["_offset"], r["_length"]) for r in rows if r["levtype"] == "sfc"}
        return self._index[key]

    def raw(self, run, h, m, param, uk):
        kind = self.kind(m)
        ix = self.index(run, h, kind)
        if (m, param) not in ix:
            raise Missing(f"{param} {self.path(run, h, kind)}")
        return grib(self.fetch(self.path(run, h, kind) + ".grib2", *ix[m, param]), uk)

    def ready(self, run, h):
        """When Google has it: up to 1.6 hours after Amazon for the 06 and 18 UTC runs, but Amazon refuses so many requests
        that a run cannot be read from there. Amazon only fills in single files."""
        return all(exists(self.HOSTS[0] + self.path(run, x, self.kind(m)) + ".index") for m in (0, 1) for x in (h, h // 12 * 6))

    def field(self, run, h, m, name):
        if name == "msl":
            return self.raw(run, h, m, "msl", False) / 100
        if name in "uv":
            return self.raw(run, h, m, "10" + name, False) * MPH
        if name == "gust":
            try:                         # its name is 10fg up to hour 90 and 10fg3 after that
                return self.raw(run, h, m, "10fg3" if h > 90 else "10fg", True) * MPH
            except Missing:
                return self.raw(run, h, m, "10fg" if h > 90 else "10fg3", True) * MPH
        if name in ("rain", "snow"):     # since the start of the run
            if h <= 0:
                return np.zeros((len(UKLAT), len(UKLON)), "f4")
            return self.raw(run, h, m, "tp" if name == "rain" else "sf", True) * (1000 if self.metres else 1)

    def amount(self, run, a, b, name, members=None):
        """Rain or snow in mm of water between the hours a and b of a run."""
        x = self.total(run, b, name, members)
        return np.maximum(0, x - self.total(run, a, name, members)) if a > 0 else x


class IfsEns(Ecmwf):
    id, name, centre, kind_ = "ifs", "ECMWF ENS", "ECMWF", "physics"
    sys, late, metres = "ifs", 8.0, True
    members = list(range(0, 51))        # 0 is the main run, which is also the ensemble's control

    def reach(self, run):
        return 240 if run.hour % 12 == 0 else 144

    def kind(self, m):
        return "ef" if m else "fc"

    def stream(self, run, kind):
        return "enfo" if kind == "ef" else "oper"


class AifsEns(Ecmwf):
    id, name, centre, kind_ = "aifs", "ECMWF AIFS ENS", "ECMWF", "ai"
    sys, late, slow, metres, gusts, step = "aifs-ens", 6.25, 1.25, False, False, 6
    members = list(range(0, 51))

    def kind(self, m):
        return "pf" if m else "cf"

    def stream(self, run, kind):
        return "enfo"


class Gefs(Model):
    id, name, centre, kind_ = "gefs", "NOAA GEFS", "NOAA", "physics"
    late = 6.0
    members = list(range(0, 31))
    BASE = "https://noaa-gefs-pds.s3.amazonaws.com/gefs."
    _idx = {}

    def url(self, run, h, m):
        return f"{self.BASE}{run:%Y%m%d/%H}/atmos/pgrb2sp25/{'gep' if m else 'gec'}{m:02d}.t{run:%H}z.pgrb2s.0p25.f{h:03d}"

    def ready(self, run, h):
        return exists(self.url(run, h, 30) + ".idx") and exists(self.url(run, h, 0) + ".idx") and exists(self.url(run, h, 17) + ".idx")

    def idx(self, u):
        if u not in self._idx:
            rows = [x.split(":") for x in get(u + ".idx").decode().splitlines() if x]
            at = [int(r[1]) for r in rows]
            self._idx[u] = {(r[3], r[4]): (at[i], at[i + 1] - at[i] if i + 1 < len(rows) else None) for i, r in enumerate(rows)}
        return self._idx[u]

    def raw(self, run, h, m, var, level, uk):
        u = self.url(run, h, m); ix = self.idx(u)
        if (var, level) not in ix:
            raise Missing(f"{var} {u}")
        return grib(get(u, *ix[var, level]), uk)

    def field(self, run, h, m, name):
        if name == "msl":
            return self.raw(run, h, m, "PRMSL", "mean sea level", False) / 100
        if name in "uv":
            return self.raw(run, h, m, name.upper() + "GRD", "10 m above ground", False) * MPH
        if name == "gust":
            return self.raw(run, h, m, "GUST", "surface", True) * MPH
        # rain: the total of 3 hours at 3, 9, 15... and of 6 hours at 6, 12, 18...
        p = self.raw(run, h, m, "APCP", "surface", True)
        return p if name == "rain" else p * np.clip(self.raw(run, h, m, "CSNOW", "surface", True), 0, 1)

    def amount(self, run, a, b, name, members=None):
        t, h = 0, b
        while h > a:
            x = fields(self, run, h, name, members)
            if h % 6 == 0 and h - 6 < a:         # only the second half of a 6-hour total
                x = np.maximum(0, x - fields(self, run, h - 3, name, members))
            t, h = t + x, h - (3 if h % 6 else 6)
        return t


class MogrepsG(Model):
    id, name, centre, kind_ = "mogreps", "Met Office MOGREPS-G", "Met Office", "physics"
    late = 8.0
    members = list(range(0, 18))
    together = True      # one file holds every member
    BASE = "https://met-office-global-ensemble-model-data.s3.eu-west-2.amazonaws.com/global-ensemble/"

    def url(self, run, h, what):
        return f"{self.BASE}{run:%Y/%m/%d/T%H%MZ}/{run + dt.timedelta(hours=h):%Y%m%dT%H%MZ}-PT{h:04d}H00M-{what}.nc"

    def ready(self, run, h):
        return exists(self.url(run, h, "pressure_at_mean_sea_level")) and all(any(exists(self.url(run, h, x + k)) for k in ("-PT03H", "-PT01H")) for x in ("wind_gust_at_10m_max", "snowfall_accumulation"))

    def three(self, run, h, what):
        """The files for the 3 hours up to h: one for each hour at first, one for all three later in the run."""
        def hourly():
            return [self.raw(run, k, what + "-PT01H", True) for k in (h - 2, h - 1, h)]
        def together():
            return [self.raw(run, h, what + "-PT03H", True)]
        first, second = (hourly, together) if h <= 132 else (together, hourly)
        try:
            return first()
        except Missing:
            return second()

    def raw(self, run, h, what, uk):
        """Every member of one file, cut to the page's grid. The whole file is fetched (about 30 MB): its pieces are so
        scattered that reading only the UK takes far longer."""
        import h5py
        lats, lons = (UKLAT, UKLON) if uk else (LAT, LON)
        with h5py.File(io.BytesIO(get(self.url(run, h, what))), "r") as f:
            v = next(f[k] for k in f if getattr(f[k], "ndim", 0) == 3)
            la, lo = f["latitude"][:], f["longitude"][:]
            y0, x0 = np.searchsorted(la, lats.min()) - 1, np.searchsorted(lo, lons.min()) - 1
            a = v[:, y0:np.searchsorted(la, lats.max()) + 1, x0:np.searchsorted(lo, lons.max()) + 1]
            unit = v.attrs.get("units", ""); unit = (unit.decode() if isinstance(unit, bytes) else str(unit)).strip()
        a = np.where(np.abs(a) > 1e20, 0, a)
        dy, dx = (la[-1] - la[0]) / (len(la) - 1), (lo[-1] - lo[0]) / (len(lo) - 1)
        return np.stack([bilinear(la[0] + y0 * dy, dy, lo[0] + x0 * dx, dx, p, lats, lons, False) for p in a]), unit

    def fields(self, run, h, name):
        if name == "msl":
            return self.raw(run, h, "pressure_at_mean_sea_level", False)[0] / 100
        if name == "wind":
            return self.raw(run, h, "wind_speed_at_10m", False)[0] * MPH
        return np.max([p[0] for p in self.three(run, h, "wind_gust_at_10m_max")], 0) * MPH

    def amount(self, run, a, b, name, members=None):
        what = "precipitation_accumulation" if name == "rain" else "snowfall_accumulation"
        parts = [p for x in POOL.map(lambda h: self.three(run, h, what), range(a + 3, b + 1, 3)) for p in x]
        t = np.maximum(0, np.sum([p[0] * (1000 if p[1] == "m" else 1) for p in parts], 0))
        return t if members is None else t[[self.members.index(m) for m in members]]


class Geps(Model):
    id, name, centre, kind_ = "geps", "Canadian GEPS", "ECCC", "physics"
    every, late, gusts = 12, 6.5, False
    members = list(range(0, 21))
    together = True

    def url(self, run, h, what):
        return f"https://dd.weather.gc.ca/{run:%Y%m%d}/WXO-DD/ensemble/geps/grib2/raw/{run:%H}/{h:03d}/CMC_geps-raw_{what}_latlon0p5x0p5_{run:%Y%m%d%H}_P{h:03d}_allmbrs.grib2"

    def ready(self, run, h):
        return all(exists(self.url(run, h, x)) for x in ("PRMSL_MSL_0", "ASNOW_SFC_0", "APCP_SFC_0", "WIND_TGL_10"))

    def raw(self, run, h, what, uk):
        d, at, out = get(self.url(run, h, what)), 0, {}
        while at < len(d):
            n = int.from_bytes(d[at + 8:at + 16], "big")
            g, m = grib(d[at:at + n], uk, "number"); out[m] = g; at += n
        return np.stack([out[m] for m in self.members])

    def fields(self, run, h, name):
        return self.raw(run, h, "PRMSL_MSL_0", False) / 100 if name == "msl" else self.raw(run, h, "WIND_TGL_10", False) * MPH

    def amount(self, run, a, b, name, members=None):
        what = "APCP_SFC_0" if name == "rain" else "ASNOW_SFC_0"
        def total(h):
            if (run, h, what) not in self._totals:
                self._totals[run, h, what] = self.raw(run, h, what, True)
            return self._totals[run, h, what]
        t = np.maximum(0, total(b) - total(a)) if a > 0 else total(b)
        return t if members is None else t[[self.members.index(m) for m in members]]


class AiGefs(Model):
    """This server blocks whoever asks too often (120 requests a minute), so each file is fetched once and whole, two in a second at most."""
    id, name, centre, kind_ = "aigefs", "NOAA AIGEFS", "NOAA", "ai"
    late, gusts, falls, step = 4.25, False, ("rain",), 6
    members = list(range(0, 31))
    _had, _lock, _next = {}, threading.Lock(), 0.0

    def url(self, run, h, m):
        return f"https://nomads.ncep.noaa.gov/pub/data/nccf/com/aigefs/prod/aigefs.{run:%Y%m%d/%H}/mem{m:03d}/model/atmos/grib2/aigefs.t{run:%H}z.sfc.f{h:03d}.grib2"

    def ready(self, run, h):
        return all(exists(self.url(run, h, m)) for m in (0, 30))

    def field(self, run, h, m, name):
        key = (run, h, m)
        if key not in self._had:
            with self._lock:
                wait = max(0.0, self._next - time.monotonic())
                AiGefs._next = max(self._next, time.monotonic()) + 0.55
            time.sleep(wait)
            d, at, got = get(self.url(run, h, m)), 0, {}
            while at < len(d):
                n = int.from_bytes(d[at + 8:at + 16], "big"); part = d[at:at + n]; at += n
                g = eccodes.codes_new_from_message(part)
                cat, num = eccodes.codes_get(g, "parameterCategory"), eccodes.codes_get(g, "parameterNumber")
                eccodes.codes_release(g)
                if (cat, num) in ((3, 1), (3, 0), (3, 192)):
                    got["msl"] = grib(part, False) / 100
                elif (cat, num) == (1, 8):
                    got["rain"] = grib(part, True)
            self._had[key] = got
        if name not in self._had[key]:
            raise Missing(f"{name} {self.url(run, h, m)}")
        return self._had[key][name]

    def amount(self, run, a, b, name, members=None):
        return sum(fields(self, run, h, name, members) for h in range(a + 6, b + 1, 6))


class IconEps(Model):
    """Has no pressure at sea level and is on its own triangles: both are worked out here."""
    id, name, centre, kind_ = "icon", "DWD ICON-EPS", "DWD", "physics"
    late, falls, step = 3.75, ("rain",), 6
    members = list(range(1, 41))
    _mesh, _lock = None, threading.Lock()

    def reach(self, run):
        return 180 if run.hour % 12 == 0 else 120

    def url(self, run, h, m, what):
        return f"https://opendata.dwd.de/weather/nwp/v1/m/icon-eps/p/{what}/r/{run:%Y-%m-%dT%H}%3A00/e/{m:02d}/s/PT{h:03d}H00M.grib2"

    def ready(self, run, h):
        return all(exists(self.url(run, h, m, x)) for x in ("PS", "T_2M", "VMAX_10M", "TOT_PREC") for m in (1, 23, 40))

    def mesh(self, run):
        """For each point of the two grids: the three nearest corners of the triangles and how much each one counts."""
        from scipy.spatial import Delaunay
        with self._lock:
            if self._mesh is None:
                la, lo, up = (values(get(self.url(run, 0, 1, x))) for x in ("CLAT", "CLON", "HSURF"))
                if np.abs(la).max() < 2:
                    la, lo = np.degrees(la), np.degrees(lo)
                lo = (lo + 180) % 360 - 180
                near = np.flatnonzero((la > 38) & (la < 70) & (lo > -43) & (lo < 23))
                tri = Delaunay(np.c_[lo[near], la[near]])
                def weights(lats, lons):
                    q = np.stack(np.meshgrid(lons, lats), -1).reshape(-1, 2)
                    s = tri.find_simplex(q); t = tri.transform[s]
                    b = np.einsum("ijk,ik->ij", t[:, :2], q - t[:, 2])
                    return near[tri.simplices[s]], np.c_[b, 1 - b.sum(1)], (len(lats), len(lons))
                self._mesh = {False: weights(LAT, LON), True: weights(UKLAT, UKLON), "up": up}
        return self._mesh

    def raw(self, run, h, m, what):
        return values(get(self.url(run, h, m, what)))

    def field(self, run, h, m, name):
        mesh = self.mesh(run)
        if name == "msl":
            up, t = mesh["up"], self.raw(run, h, m, "T_2M")
            v = self.raw(run, h, m, "PS") * np.exp(9.80665 * up / (287.05 * (t + 0.0065 * up / 2))) / 100
        elif name == "rain":
            v = self.raw(run, h, m, "TOT_PREC") if h > 0 else np.zeros(len(mesh["up"]))
        elif name == "gust":
            v = self.raw(run, h, m, "VMAX_10M") * MPH
        else:
            v = self.raw(run, h, m, name.upper() + "_10M") * MPH
        i, w, shape = mesh[name in ("gust", "rain")]
        return (v[i] * w).sum(1).reshape(shape).astype("f4")

    amount = Ecmwf.amount


POOL = ThreadPoolExecutor(24)


def fields(model, run, h, name, members=None):
    """[member, y, x]; a member that is missing is NaN. name 'wind' is the mean wind speed at 10 m."""
    ms = model.members if members is None else members
    if getattr(model, "together", False):
        a = model.fields(run, h, name)
        return a if members is None else a[[model.members.index(m) for m in ms]]

    def one(m):
        try:
            if name == "wind":
                return np.hypot(model.field(run, h, m, "u"), model.field(run, h, m, "v"))
            return model.field(run, h, m, name)
        except (Missing, RuntimeError) as e:       # build.py leaves the member out, or stops when there are too many
            print(f"no {name} for {model.id} {m} +{h}: {type(e).__name__} {str(e)[:60]}", flush=True)
            uk = name in ("gust", "rain", "snow")
            return np.full((len(UKLAT if uk else LAT), len(UKLON if uk else LON)), np.nan, "f4")
    return np.stack(list(POOL.map(one, ms)))


def at_time(model, run, t, name, members=None):
    """The field at the time t. Hours before the run come from earlier runs; a centre that has deleted those is
    filled in with ECMWF's main run, which at that point is only a few hours old for every hour it is used for."""
    c, s = source(model, run, t)
    if s > model.reach(c):
        return None
    try:
        a = fields(model, c, s, name, members)
    except Missing:
        a = None
    if c != run and model.id != "ifs" and (a is None or np.isnan(a).all()):
        main = MODELS["ifs"]
        cycle = lambda x: x.replace(hour=x.hour // 6 * 6)
        # gusts are the highest since the map before, so every 3-hourly map in between counts
        hs = range(0, model.step, main.step) if name == "gust" else (0,)
        got = [fields(main, *source(main, cycle(x), x), name, [0])[0] for x in (t - dt.timedelta(hours=k) for k in hs)]
        return np.repeat(np.max(got, 0)[None], len(members or model.members), 0)
    return a


def fallen(model, run, a, b, name, members=None):
    """Rain or snow (mm of water) between two times, across the runs that cover them."""
    total, step = 0, dt.timedelta(hours=model.step)
    while a < b:
        c, s = source(model, run, a + step)
        end = b if c == run else min(b, a + dt.timedelta(hours=model.every))
        n = int((end - a).total_seconds() // 3600)
        try:
            x = model.amount(c, s - model.step, s - model.step + n, name, members)
        except Missing:
            x = None
        if c != run and model.id != "ifs" and (x is None or np.isnan(x).all()):
            x = np.repeat(fallen(MODELS["ifs"], end.replace(hour=end.hour // 6 * 6), a, end, name, [0]), len(members or model.members), 0)
        elif x is None:
            raise Missing(f"{model.id} {name}")
        total, a = total + x, end
    return total


def source(model, run, t):
    """Which run and hour to read for the time t. Hours before the run come from the runs before it, same member."""
    c = run
    while (t - c).total_seconds() < model.step * 3600:
        c -= dt.timedelta(hours=model.every)
    return c, int((t - c).total_seconds() // 3600)


MODELS = {M.id: M() for M in (IfsEns, AifsEns, MogrepsG, Gefs, AiGefs, IconEps, Geps)}
