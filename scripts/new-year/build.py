"""New Year low: sorts every member of every open ensemble by the path of the low, and writes what the page new-year/ shows.
  python build.py OUT            the models that have a new run; does nothing when there is none (exit code 0, prints 'nothing new')
  python build.py OUT --all      every model again
  python build.py OUT --only ifs,gefs
  python build.py OUT --history 2026122600 2026122700 ...   adds past runs to the trend only
OUT holds models/<id>.json (one model's newest run), history.json, latest.json and scenes-<time>.bin.gz (what the page reads)."""
import argparse, base64, gzip, json, os, sys, time
import datetime as dt
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from sources import UTC, LON, LAT, UKLON, UKLAT, MODELS, at_time, fallen
from track import SCENARIOS, classify, near_uk

START = dt.datetime(2026, 12, 31, 0, tzinfo=UTC)       # first map
LAST = 84                                               # hours from START to the last map: 12:00 on 3 January
DAY = (24, 72)                                          # gusts, rain and snow are counted from 00:00 on 1 January to 00:00 on 3 January
OLD = 18                                                # a low that is near the UK before this hour is an older one
STALE = 24                                              # hours: a model whose newest run is this much older than the newest of all is left out
SCENE = (slice(8, 49), slice(30, 105))                  # rows and columns of the moving maps: 64 to 44 N, 25 W to 12 E
HERE = os.path.dirname(os.path.abspath(__file__))
REGIONS = json.load(open(os.path.join(HERE, "regions.json")))
RGRID = np.array(REGIONS["grid"])
CHANCES = {"gust50": ("gust", 50), "gust60": ("gust", 60), "gust70": ("gust", 70), "snow2": ("snow", 2), "snow5": ("snow", 5), "rain20": ("rain", 20)}
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
when = lambda h: START + dt.timedelta(hours=h)
iso = lambda t: t.strftime("%Y-%m-%dT%H:%MZ")
parse = lambda s: dt.datetime.strptime(s, "%Y-%m-%dT%H:%MZ").replace(tzinfo=UTC)


def covers(model, run):
    return (when(DAY[1]) - run).total_seconds() / 3600 <= model.reach(run)


def following(model, run):
    """When the next run that will be used should be complete."""
    c = run + dt.timedelta(hours=model.every)
    while not covers(model, c):
        c += dt.timedelta(hours=model.every)
    return c + dt.timedelta(hours=model.late)


SCALE = {"gust": 2, "snow": 5}                          # how the averages are packed in one byte: mph and cm times this
pack = lambda a, f: b64(np.clip(np.round(a * SCALE[f]), 0, 255).astype("u1"))


def average(data, s, f):
    """The average over all members of one scenario. A member counts for one part of its ensemble, as it does in the chances."""
    total, weight, n = 0, 0, 0
    for d in data.values():
        x = d.get("means", {}).get(s, {}).get(f)
        if x:
            w = x["n"] / len(d["members"])
            total, weight, n = total + w * np.frombuffer(base64.b64decode(x["grid"]), "u1").astype(float) / SCALE[f], weight + w, n + x["n"]
    return {"n": n, "grid": pack(total / weight, f)} if n else None


def newest(model, now):
    """The newest run that covers all of DAY and whose last map is there."""
    c = now.replace(minute=0, second=0, microsecond=0)
    c -= dt.timedelta(hours=c.hour % model.every)
    for _ in range(1 + 36 // model.every):
        h = min(int((when(LAST) - c).total_seconds() // 3600), model.reach(c))
        h -= h % 6
        if (now - c).total_seconds() > 2 * 3600 and h > 0 and covers(model, c) and model.ready(c, h):
            return c
        c -= dt.timedelta(hours=model.every)
    return None


def paths(model, run, step):
    """The low and the scenario of every member."""
    hours = [h for h in range(0, LAST + 1, step)]
    def one(h):
        s = (when(h) - run).total_seconds() / 3600
        return None if s > 144 and s % 6 else at_time(model, run, when(h), "msl")
    with ThreadPoolExecutor(6) as ex:
        maps = list(ex.map(one, hours))
    keep = [i for i, a in enumerate(maps) if a is not None and not np.isnan(a).all()]
    hours, maps = [hours[i] for i in keep], np.stack([maps[i] for i in keep], 1)
    out = []
    for i, m in enumerate(model.members):
        ok = [k for k in range(len(hours)) if not np.isnan(maps[i, k]).any()]
        if len(ok) < .8 * len(hours):
            continue
        s, t, c = classify(maps[i][ok], [hours[k] for k in ok], LON, LAT, OLD)
        near = [p for p in near_uk(t) if p[0] >= OLD] if t else []
        out.append({"m": m, "s": s, "c": [round(float(c[0]), 1), round(float(c[1]), 2)] if c else None,
                    "p": round(min(p[3] for p in near)) if near else None,
                    "t": [[p[0], round(float(p[1]), 1), round(float(p[2]), 1), round(p[3])] for p in t] if t else []})
    if len(out) < .8 * len(model.members):
        raise RuntimeError(f"{model.id}: only {len(out)} of {len(model.members)} members could be read")
    return out


def build(model, run):
    t0 = time.time()
    members = paths(model, run, model.step)
    has = {m["m"]: i for i, m in enumerate(members)}
    pick = [model.members.index(m) for m in has]
    got = {}
    if model.gusts:
        hs = range(DAY[0] + model.step, DAY[1] + 1, model.step)
        with ThreadPoolExecutor(6) as ex:
            got["gust"] = np.max(np.stack(list(ex.map(lambda h: at_time(model, run, when(h), "gust"), hs))), 0)[pick]
    for name in ("rain", "snow"):
        if name in model.falls:
            got[name] = fallen(model, run, when(DAY[0]), when(DAY[1]), name)[pick]
    for name, a in got.items():
        for i, m in enumerate(members):
            # the windiest, wettest or snowiest tenth of each region
            m[name] = [None if np.isnan(a[i]).any() else round(float(np.percentile(a[i][RGRID == r], 90)), 1) for r in range(len(REGIONS["names"]))]
    full = {f: a[~np.isnan(a).any((1, 2))] for f, a in got.items()}
    for f, a in full.items():
        if len(a) < .8 * len(members):
            raise RuntimeError(f"{model.id}: {f} for only {len(a)} of {len(members)} members")
    chance = {k: b64(np.round(200 * (full[f] >= x).mean(0)).astype("u1")) for k, (f, x) in CHANCES.items() if f in full}
    # for each scenario: the average over its members of the highest gust and of all the snow, at every point
    means = {}
    for f in ("gust", "snow"):
        if f in got:
            ok = ~np.isnan(got[f]).any((1, 2))
            for s in SCENARIOS:
                rows = got[f][ok & np.array([m["s"] == s for m in members])]
                if len(rows):
                    means.setdefault(s, {})[f] = {"n": len(rows), "grid": pack(rows.mean(0), f)}
    print(f"{model.id} {iso(run)}: {len(members)} members, {time.time() - t0:.0f} s", flush=True)
    return {"id": model.id, "run": iso(run), "made": iso(dt.datetime.now(UTC)), "members": members, "chance": chance, "means": means}


def share(members):
    return {s: round(100 * sum(m["s"] == s for m in members) / len(members), 1) for s in SCENARIOS}


def mean(shares):
    """Every model counts the same, however many members it has. Whole numbers that add up to 100."""
    v = np.array([[s[k] for k in SCENARIOS] for s in shares]).mean(0)
    f = np.floor(v).astype(int)
    for i in np.argsort(f - v)[:100 - f.sum()]:
        f[i] += 1
    return dict(zip(SCENARIOS, map(int, f)))


def trend(history):
    """For each run time: the mean of the newest run of every model at that time, no more than 12 hours older."""
    out = []
    for c in sorted({r for h in history.values() for r in h}):
        if parse(c).hour % 6:
            continue
        got = {}
        for i, h in history.items():
            r = max((x for x in h if x <= c and parse(c) - parse(x) <= dt.timedelta(hours=12)), default=None)
            if r:
                got[i] = h[r]
        if len(got) >= 3:
            out.append({"run": c, "chance": mean(got.values()), "models": len(got)})
    return out


def typical(name, data):
    """The member nearest the middle of its scenario, from the models that have 3-hourly maps with wind and snow."""
    rows = [(i, m) for i, d in data.items() for m in d["members"] if m["s"] == name]
    usable = [(i, m) for i, m in rows if MODELS[i].step == 3 and MODELS[i].gusts and "snow" in MODELS[i].falls and m["t"]]
    if not usable:
        return None
    def v(m):
        c = m["c"] or [LAST, m["t"][-1][2] if m["t"] else 55]
        return [c[0] / 6, c[1] / .8, (m["p"] or 990) / 6]
    every = np.array([v(m) for _, m in rows if m["t"]])
    mid = np.median(every, 0)
    i, m = min(usable, key=lambda r: float(np.abs(np.array(v(r[1])) - mid).sum()) + (3 if r[1]["c"] is None and name != "none" else 0))
    return i, m


def quart(v):
    v = [x for x in v if x is not None]
    return [round(float(q)) for q in np.percentile(v, [25, 50, 75])] if v else None


def scene(model, run, m):
    """Hourly story of one member for the moving map: pressure, mean wind and snow so far."""
    hs = list(range(0, LAST + 1, 3))
    empty = np.full((len(LAT), len(LON)), np.nan)
    def one(name):
        a = list(ex.map(lambda h: at_time(model, run, when(h), name, [m]), hs))
        a = [empty if x is None else x[0] for x in a]
        for k in range(1, len(a)):               # past the end of the run the last map stays
            a[k] = a[k - 1] if np.isnan(a[k]).all() else a[k]
        return a
    with ThreadPoolExecutor(6) as ex:
        p, w = one("msl"), one("wind")
        def fall(h):
            return fallen(model, run, when(h - 3), when(h), "snow", [m])[0] if DAY[0] < h <= DAY[1] else np.zeros((len(UKLAT), len(UKLON)))
        s = np.cumsum(np.nan_to_num(np.stack(list(ex.map(fall, hs)))), 0)
    p = np.clip(np.round((np.stack(p)[(slice(None),) + SCENE] - 930) * 2), 0, 255).astype("u1")
    w = np.clip(np.round(np.nan_to_num(np.stack(w)[(slice(None),) + SCENE]) * 2), 0, 255).astype("u1")
    return p.tobytes() + w.tobytes() + np.clip(np.round(s * 5), 0, 255).astype("u1").tobytes()


def publish(out, data, history, now):
    top = max(parse(d["run"]) for d in data.values())
    data = {i: d for i, d in data.items() if top - parse(d["run"]) <= dt.timedelta(hours=STALE)}
    shares = {i: share(d["members"]) for i, d in data.items()}
    chance = mean(shares.values())
    scenarios, blob = [], b""
    for s in SCENARIOS:
        rows = [m for d in data.values() for m in d["members"] if m["s"] == s]
        x = {"id": s, "chance": chance[s], "members": len(rows), "rep": None}
        cross = [m["c"] for m in rows if m["c"]]
        if cross:
            x["cross"] = {"hours": quart([c[0] for c in cross]), "n": len(cross)}
        x["p"] = quart([m["p"] for m in rows])
        for f in ("gust", "snow", "rain"):
            v = [m[f] for m in rows if m.get(f)]
            if v:
                x[f] = [quart([r[k] for r in v]) for k in range(len(REGIONS["names"]))]
        x["mean"] = {f: average(data, s, f) for f in SCALE}
        rep = typical(s, data)
        if rep:
            i, m = rep
            try:
                b = scene(MODELS[i], parse(data[i]["run"]), m["m"])
                near = [p for p in near_uk(m["t"]) if p[0] >= OLD]
                x["rep"] = {"model": i, "m": m["m"], "at": len(blob), "t": m["t"],
                            "show": min(near, key=lambda p: abs(p[1] + 2.5) + .02 * abs(p[2] - 54))[0] if near else 42}
                blob += b
            except Exception as e:      # the page can do without one moving map
                print(f"no map for {s}: {type(e).__name__} {e}")
        scenarios.append(x)
    layers = {}
    for k in CHANCES:
        g = [np.frombuffer(base64.b64decode(d["chance"][k]), "u1").astype(float) for d in data.values() if k in d["chance"]]
        if g:
            layers[k] = {"models": len(g), "grid": b64(np.round(np.mean(g, 0)).astype("u1"))}
    regions = []
    for r, n in enumerate(REGIONS["names"]):
        row = {"name": n}
        for k, (f, lim) in CHANCES.items():
            by = [np.mean([m[f][r] >= lim for m in d["members"] if m.get(f) and m[f][r] is not None]) for d in data.values() if f in d["members"][0]]
            if by:
                row[k] = round(100 * float(np.mean(by)))
        regions.append(row)
    models = [{"id": i, "name": M.name, "centre": M.centre, "kind": M.kind_, "size": len(M.members),
               **({"run": data[i]["run"], "made": data[i]["made"], "share": shares[i], "n": len(data[i]["members"]), "next": iso(following(M, parse(data[i]["run"])))} if i in data else {"run": None})} for i, M in MODELS.items()]
    page = {"made": iso(now), "start": iso(START), "last": LAST, "chance": chance, "models": models, "trend": trend(history)[-20:], "scenarios": scenarios,
            "tracks": [{"o": i, "m": m["m"], "s": m["s"], "p": m["p"], "t": [v for p in m["t"] for v in p]} for i, d in data.items() for m in d["members"]],
            "layers": layers, "regions": regions,
            "grid": {"scene": [float(LON[SCENE[1]][0]), float(LAT[SCENE[0]][0]), .5, len(LON[SCENE[1]]), len(LAT[SCENE[0]]), LAST // 3 + 1],
                     "uk": [float(UKLON[0]), float(UKLAT[0]), .25, len(UKLON), len(UKLAT)]}}
    # a new name each time, so that a browser never puts new numbers with old maps; the last three stay for pages that are open
    page["scenes"] = f"scenes-{now:%Y%m%d%H%M%S}.bin.gz"
    with open(os.path.join(out, page["scenes"]), "wb") as f:
        f.write(gzip.compress(blob, 9, mtime=0))
    write(out, "latest.json", page)
    for f in sorted(x for x in os.listdir(out) if x.startswith("scenes-"))[:-3]:
        os.remove(os.path.join(out, f))
    print("chances", chance, "| members", sum(len(d["members"]) for d in data.values()), "| models", len(data))


def write(out, name, x):
    p = os.path.join(out, name)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p + ".new", "w") as f:
        json.dump(x, f, separators=(",", ":"), allow_nan=False)
    os.replace(p + ".new", p)


def read(out, name, other):
    try:
        return json.load(open(os.path.join(out, name)))
    except FileNotFoundError:
        return other


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out"); ap.add_argument("--all", action="store_true"); ap.add_argument("--only", default="")
    ap.add_argument("--history", nargs="*"); ap.add_argument("--again", action="store_true", help="only put the files together again")
    a = ap.parse_args()
    now = dt.datetime.now(UTC)
    ids = [i for i in (a.only.split(",") if a.only else MODELS)]
    history = read(a.out, "history.json", {})
    if a.history:
        for i in ids:
            for r in a.history:
                run = dt.datetime.strptime(r, "%Y%m%d%H").replace(tzinfo=UTC)
                if run.hour % MODELS[i].every or iso(run) in history.get(i, {}):
                    continue
                try:
                    history.setdefault(i, {})[iso(run)] = share(paths(MODELS[i], run, max(6, MODELS[i].step)))
                    print(i, r, history[i][iso(run)], flush=True)
                    write(a.out, "history.json", history)
                except Exception as e:
                    print(f"{i} {r}: {type(e).__name__} {e}", flush=True)
    data = {i: d for i in MODELS if (d := read(a.out, f"models/{i}.json", None))}
    new = 0
    for i in ids if not (a.again or a.history) else []:
        try:
            run = newest(MODELS[i], now)
            if run is None:
                print(f"{i}: no complete run found")
            elif a.all or i not in data or parse(data[i]["run"]) < run:
                data[i] = build(MODELS[i], run)
                history.setdefault(i, {})[iso(run)] = share(data[i]["members"])
                write(a.out, f"models/{i}.json", data[i]); write(a.out, "history.json", history); new += 1
        except Exception as e:          # one centre that is late or down must not stop the others
            print(f"::warning::{i}: {type(e).__name__} {e}", flush=True)
    if not (new or a.again or a.history):
        print("nothing new"); return
    if data:
        publish(a.out, data, history, now)


if __name__ == "__main__":
    main()
