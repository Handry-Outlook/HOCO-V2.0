"""Every member by itself, for the page v3/new-year-members.html: its snow on the 1 km grid and the path of its low.
  python members.py OUT CACHE     CACHE: the members finesnow.py keeps. OUT/models: the lows build.py found. Writes OUT/members/
finesnow.py calls it at the end of every round. For each run of each ensemble:
  <id>-<run>.json              the members
  <id>-<run>-fall.bin.gz       snow that falls, one byte for each square and member: which of LEVELS; -lie the same for snow that settles
and index.json lists them. The files are looked at anew each time, so nothing else has to be remembered."""
import datetime as dt, glob, gzip, json, os, re, shutil, sys
import numpy as np
import finesnow as fine

LEVELS = np.array([0, .2, .5, .75, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 10, 12, 15, 18, 22, 27, 33, 40, 50, 65, 80])      # cm
KEEP = 4             # runs of each ensemble
SEED = os.path.join(fine.SEED, "members")
# id: name, what it is, the id of its snow in the cache, the id of its lows
MODELS = {
    "mogrepsuk": ("Met Office MOGREPS-UK", "2 km cells: real detail. 3 new members every hour, the last 12 hours together", "mogrepsuk", None),
    "ifs": ("ECMWF ENS", "Global, physics", "ifs", "ifs"), "aifs": ("ECMWF AIFS ENS", "Global, AI", "aifs", "aifs"),
    "mogreps": ("Met Office MOGREPS-G", "Global, physics", "mogreps", "mogreps"), "gefs": ("NOAA GEFS", "Global, physics", "gefs", "gefs"),
    "icon": ("DWD ICON-EPS", "Global with a finer part over Europe, physics", "iconeu", "icon"), "geps": ("Canada GEPS", "Global, physics", "geps", "geps"),
    "aigefs": ("NOAA AIGEFS", "Global, AI. It gives no snow", None, "aigefs"),
}
UK = 12              # hourly runs of MOGREPS-UK that count as one


def pack(a):
    return gzip.compress(np.digitize(a.astype("f4"), (LEVELS[1:] + LEVELS[:-1]) / 2).astype("u1").tobytes(), 9, mtime=0)


def snows(cache, sid):
    """The runs in the cache: {run: [(run of the part, file)]}."""
    fs = {}
    for f in glob.glob(os.path.join(cache, str(fine.FORM), f"{sid}-[0-9][0-9][0-9][0-9].npz")):
        fs[dt.datetime(2026, 12, int(f[-8:-6]), int(f[-6:-4]), tzinfo=fine.UTC)] = f
    if sid != "mogrepsuk":
        return {r: [(r, f)] for r, f in fs.items()}
    parts = lambda r: [(q, fs[q]) for k in range(UK) if (q := r - dt.timedelta(hours=k)) in fs]
    return {r: p for r in fs if len(p := parts(r)) == UK and (r == max(fs) or r.hour % 6 == 0)}


def make(out, i, run, parts, lows):
    """Writes the files of one run. parts: its snow, or None. lows: its members from build.py, or None."""
    base, rows = os.path.join(out, f"{i}-{run:%Y%m%d%H}"), {}
    if parts:
        d = [(r, np.load(f)) for r, f in parts]; fall, lie = (np.concatenate([x[k] for _, x in d]).astype("f4") for k in ("fall", "lie"))
        for k, a in (("fall", fall), ("lie", lie)):
            with open(f"{base}-{k}.bin.gz", "wb") as f:
                f.write(pack(a))
        spots = [np.stack([a[:, at].mean(1) for at in fine.SPOT], 1).astype(float).round(1).tolist() for a in (fall, lie)]
        who, g = [(int(m), r) for r, x in d for m in x["m"]], fine.routes(fall)
        for n, (m, r) in enumerate(who):
            rows[(m, r)] = {"m": m, **({"r": f"{r:%Y-%m-%dT%H:%MZ}"} if len(parts) > 1 else {}), "n": n, "g": fine.IDS[g[n]], "road": round(100 * float((fall[n][fine.BAND] >= 1).mean())), "fall": spots[0][n], "lie": spots[1][n]}
    for x in lows or []:
        row = rows.setdefault((x["m"], run), {"m": x["m"]})
        row.update(s=x["s"], p=x["p"], c=x["c"], t=[p for p in x["t"] if -26 < p[1] < 16])
    fine.write({"id": i, "run": f"{run:%Y-%m-%dT%H:%MZ}", "snow": bool(parts), "low": bool(lows), "members": [rows[k] for k in sorted(rows, key=lambda k: (-k[1].timestamp(), k[0]))]}, base + ".json")
    print("members", i, f"{run:%d %b %Hz}", len(rows), "snow" if parts else "", "lows" if lows else "", flush=True)


def main(out, cache):
    root = out; out = os.path.join(out, "members"); os.makedirs(out, exist_ok=True)
    for f in glob.glob(os.path.join(SEED, "*-[0-9]*")):
        if os.path.abspath(SEED) != os.path.abspath(out) and not os.path.exists(os.path.join(out, os.path.basename(f))):
            shutil.copy(f, out)
    index = []
    for i, (name, about, sid, low) in MODELS.items():
        got = snows(cache, sid) if sid else {}; d = fine.read(root, "models", f"{low}.json") if low else {}
        lows = {dt.datetime.fromisoformat(d["run"].replace("Z", "+00:00")): d["members"]} if d else {}
        for run in sorted(got.keys() | lows.keys()):
            old = fine.read(out, f"{i}-{run:%Y%m%d%H}.json")
            if not old or run in got and not old["snow"]:
                keep = [x for x in old.get("members", []) if "t" in x] if old else []
                make(out, i, run, got.get(run), lows.get(run) or [{"s": x["s"], "p": x["p"], "c": x["c"], "t": x["t"], "m": x["m"]} for x in keep])
            elif run in lows and not old["low"]:      # the snow came first
                by = {x["m"]: x for x in lows[run]}
                for x in old["members"]:
                    if x["m"] in by:
                        x.update({k: by[x["m"]][k] for k in ("s", "p", "c")}, t=[p for p in by[x["m"]]["t"] if -26 < p[1] < 16])
                fine.write({**old, "low": True}, out, f"{i}-{run:%Y%m%d%H}.json"); print("members", i, run, "lows added", flush=True)
        runs = sorted({re.search(r"-(\d{10})", f)[1] for f in glob.glob(os.path.join(out, f"{i}-*.json"))})
        if i == "mogrepsuk":
            runs = [r for r in runs if r == runs[-1] or int(r[-2:]) % 6 == 0]
        runs = runs[-KEEP:]
        for f in glob.glob(os.path.join(out, f"{i}-*")):
            if re.search(r"-(\d{10})", f)[1] not in runs:
                os.remove(f)
        heads = [fine.read(out, f"{i}-{r}.json") for r in reversed(runs)]
        index.append({"id": i, "name": name, "about": about, "runs": [{"run": h["run"], "file": f"{i}-{r}", "n": len(h["members"]), "snow": h["snow"], "low": h["low"]} for h, r in zip(heads, reversed(runs))]})
    h = os.path.join(out, "height.bin.gz")
    if not os.path.exists(h):
        with open(h, "wb") as f:
            f.write(gzip.compress(np.clip(np.round(fine.HEIGHT / 4), 0, 255).astype("u1").tobytes(), 9, mtime=0))
    fine.write({"form": 1, "levels": LEVELS.tolist(), "grid": [float(fine.LON[0]), float(fine.LAT[0]), .015, .01, len(fine.LON), len(fine.LAT)], "zero": "2026-12-31T00:00Z", "start": f"{fine.START:%Y-%m-%dT%H:%MZ}", "end": f"{fine.END:%Y-%m-%dT%H:%MZ}",
                "m4": fine.M4.tolist(), "places": [[n, lon, lat, int(fine.HEIGHT[at].mean())] for (n, lon, lat), at in zip(fine.PLACES, fine.SPOT)], "models": index}, out, "index.json")


if __name__ == "__main__":
    main(*sys.argv[1:3])
