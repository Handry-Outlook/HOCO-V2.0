"""Where the main, single forecast of every centre takes the New Year low: the solid lines of the live map in v3/new-year.html.
The low is found as in the ensembles (track.py), on the same half-degree grid but further west. Hours count from 00:00 UTC on 31 December.
  python single.py OUT [ID RUN ...]      reads the runs that are new, or the ones named (2026123012), into the "det" part of OUT/tracks.json"""
import datetime as dt, io, json, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
import eccodes, h5py, numpy as np
from sources import LAT, UTC, Missing, bilinear, exists, get
import track

START = dt.datetime(2026, 12, 31, tzinfo=UTC)
FIRST, LAST = -6, 72
OLD = 18                             # as in build.py: a low that is near the UK before this hour is an older one
WEST = np.arange(-50, 20.01, .5)


def field(data):
    """One GRIB message in Pa on a regular grid -> hPa on LAT x WEST."""
    g = eccodes.codes_new_from_message(data)
    try:
        nx, ny = eccodes.codes_get(g, "Ni"), eccodes.codes_get(g, "Nj")
        la0, la1, lo0, dx = (eccodes.codes_get(g, k) for k in ("latitudeOfFirstGridPointInDegrees", "latitudeOfLastGridPointInDegrees", "longitudeOfFirstGridPointInDegrees", "iDirectionIncrementInDegrees"))
        a = eccodes.codes_get_values(g).reshape(ny, nx) / 100
    finally:
        eccodes.codes_release(g)
    return bilinear(la0, (la1 - la0) / (ny - 1), lo0, dx, a, LAT, WEST, abs(nx * dx) > 359)


class Noaa:
    def __init__(self, step, url):
        self.step, self.url = step, url

    def map(self, run, h):
        u = self.url.format(run=run, h=h)
        rows = [r.split(":") for r in get(u + ".idx", tries=3).decode().splitlines() if r]
        k = next(i for i, r in enumerate(rows) if r[3] == "PRMSL")
        a = int(rows[k][1])
        return field(get(u, a, int(rows[k + 1][1]) - a if k + 1 < len(rows) else None, tries=4))


class Slow(Noaa):
    """NOMADS blocks whoever asks too often."""
    lock, next = threading.Lock(), 0.0

    def map(self, run, h):
        with self.lock:
            wait = max(0.0, Slow.next - time.monotonic())
            Slow.next = max(Slow.next, time.monotonic()) + 1.1
        time.sleep(wait)
        return super().map(run, h)


class Ecmwf:
    def __init__(self, step, url):
        self.step, self.url = step, "https://storage.googleapis.com/ecmwf-open-data/" + url

    def map(self, run, h):
        u = self.url.format(run=run, h=h)
        r = next(r for x in get(u + ".index", tries=4).decode().splitlines() if x and (r := json.loads(x))["param"] == "msl")
        return field(get(u + ".grib2", r["_offset"], r["_length"], tries=4))


class Whole:
    """A file with nothing but the pressure in it."""
    def __init__(self, step, url):
        self.step, self.url = step, url

    def map(self, run, h):
        return field(get(self.url.format(run=run, h=h), tries=4))


class MetOffice(Whole):
    def map(self, run, h):
        with h5py.File(io.BytesIO(get(self.url.format(run=run, h=h, at=run + dt.timedelta(hours=h)), tries=4))) as f:
            la, lo = f["latitude"][:], f["longitude"][:]
            return bilinear(la[0], (la[-1] - la[0]) / (len(la) - 1), lo[0], (lo[-1] - lo[0]) / (len(lo) - 1), f["air_pressure_at_sea_level"][:] / 100, LAT, WEST, True)


class Icon(Whole):
    """On triangles: every point of the grid lies between the middles of three of them."""
    lock, mesh = threading.Lock(), None

    def values(self, u):
        g = eccodes.codes_new_from_message(get(u, tries=4))
        try:
            return eccodes.codes_get_values(g)
        finally:
            eccodes.codes_release(g)

    def map(self, run, h):
        with self.lock:
            if self.mesh is None:
                from scipy.spatial import Delaunay
                la, lo = (self.values(self.url.format(run=run, h=0).replace("/PMSL/", f"/{x}/")) for x in ("CLAT", "CLON"))
                if np.abs(la).max() < 2:
                    la, lo = np.degrees(la), np.degrees(lo)
                lo = (lo + 180) % 360 - 180
                near = np.flatnonzero((la > 39) & (la < 69) & (lo > -51) & (lo < 21))
                tri = Delaunay(np.c_[lo[near], la[near]])
                q = np.stack(np.meshgrid(WEST, LAT), -1).reshape(-1, 2)
                s = tri.find_simplex(q)
                t = tri.transform[s]
                b = np.einsum("ijk,ik->ij", t[:, :2], q - t[:, 2])
                self.mesh = near[tri.simplices[s]], np.c_[b, 1 - b.sum(1)]
        i, w = self.mesh
        return ((self.values(self.url.format(run=run, h=h))[i] * w).sum(1) / 100).reshape(len(LAT), len(WEST)).astype("f4")


SINGLE = {      # by the id of the ensemble of the same centre
    "ifs": Ecmwf(3, "{run:%Y%m%d/%Hz}/ifs/0p25/oper/{run:%Y%m%d%H}0000-{h}h-oper-fc"),
    "aifs": Ecmwf(6, "{run:%Y%m%d/%Hz}/aifs-single/0p25/oper/{run:%Y%m%d%H}0000-{h}h-oper-fc"),
    "mogreps": MetOffice(3, "https://met-office-atmospheric-model-data.s3.eu-west-2.amazonaws.com/global-deterministic-10km/{run:%Y%m%dT%H%MZ}/{at:%Y%m%dT%H%MZ}-PT{h:04d}H00M-pressure_at_mean_sea_level.nc"),
    "gefs": Noaa(3, "https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.{run:%Y%m%d/%H}/atmos/gfs.t{run:%H}z.pgrb2.0p25.f{h:03d}"),
    "aigefs": Slow(6, "https://nomads.ncep.noaa.gov/pub/data/nccf/com/aigfs/prod/aigfs.{run:%Y%m%d/%H}/model/atmos/grib2/aigfs.t{run:%H}z.sfc.f{h:03d}.grib2"),
    "icon": Icon(3, "https://opendata.dwd.de/weather/nwp/v1/m/icon/p/PMSL/r/{run:%Y-%m-%dT%H}%3A00/s/PT{h:03d}H00M.grib2"),
    "geps": Whole(3, "https://dd.weather.gc.ca/{run:%Y%m%d}/WXO-DD/model_gdps/15km/{run:%H}/{h:03d}/{run:%Y%m%dT%HZ}_MSC_GDPS_Pressure_MSL_LatLon0.15_PT{h:03d}H.grib2"),
}


def path(i, run):
    """[[hour, lon, lat, hPa], ...] of a run, [] when it has no such low, or None when too much of it is missing (or not there yet)."""
    m, off = SINGLE[i], int((START - run).total_seconds() // 3600)      # off: how old the run is at hour 0
    hours = [h for h in range(FIRST, LAST + 1, m.step) if h + off >= 0]

    def one(h):
        try:
            return m.map(run, h + off)
        except (Missing, StopIteration):
            return None
    try:
        if one(48) is None:                                  # after the low has crossed the UK
            return None
        with ThreadPoolExecutor(6) as ex:
            maps = list(ex.map(one, hours))
    except (RuntimeError, OSError, ValueError, KeyError) as x:
        print(f"single {i} {run:%d %Hz}: {type(x).__name__} {str(x)[:140]}")
        return None
    ok = [k for k, a in enumerate(maps) if a is not None and not np.isnan(a).any()]
    if len(ok) < .65 * len(hours):
        return None
    _, t, _ = track.classify(np.stack([maps[k] for k in ok]), [hours[k] for k in ok], WEST, LAT, OLD)
    return [[p[0], round(float(p[1]), 2), round(float(p[2]), 2), round(float(p[3]), 1)] for p in t] if t else []


def update(det, now, seconds=75):
    """Adds the newest runs that are not in det yet, {id: {run: track}}; stops starting new ones after some seconds."""
    until = time.monotonic() + seconds

    def one(i):
        r = now.replace(minute=0, second=0, microsecond=0)
        r -= dt.timedelta(hours=r.hour % 6)
        for k in range(4):
            run = r - dt.timedelta(hours=6 * k)
            key = run.strftime("%Y-%m-%dT%H:%MZ")
            if key in det.get(i, {}):
                return
            if time.monotonic() > until or i == "geps" and run.hour % 12:
                continue
            if (now - run).total_seconds() < 3 * 3600:
                continue
            t = path(i, run)
            if t is not None:
                det.setdefault(i, {})[key] = t
                print(f"single {i} {run:%d %Hz}: {len(t)} positions", flush=True)
                return
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(one, SINGLE))
    return {i: dict(sorted(det[i].items())) for i in SINGLE if i in det}


if __name__ == "__main__":
    f = sys.argv[1] + "/tracks.json"
    with open(f) as x:
        d = json.load(x)
    det = d.get("det", {})
    if len(sys.argv) > 2:
        for i in sys.argv[2].split(","):
            for r in sys.argv[3:]:
                run = dt.datetime.strptime(r, "%Y%m%d%H").replace(tzinfo=UTC)
                t = path(i, run)
                print(i, r, None if t is None else len(t), flush=True)
                if t is not None:
                    det.setdefault(i, {})[run.strftime("%Y-%m-%dT%H:%MZ")] = t
        d["det"] = det
    else:
        d["det"] = update(det, dt.datetime.now(UTC))
    with open(f, "w") as x:
        json.dump(d, x, separators=(",", ":"))
