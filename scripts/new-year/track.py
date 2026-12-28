"""Finds the New Year low in one member and says which scenario it belongs to. Positions are lon, lat; pressure in hPa."""
import numpy as np
from scipy.ndimage import gaussian_filter, minimum_filter

# id, short name; the scenarios go from south to north by where the low crosses 2 degrees W, then "no clear low"
SCENARIOS = ["channel", "south", "north", "scotland", "none"]
CROSS = -2.0
EDGES = (50.6, 53.2, 56.0)      # Channel | southern England and Wales | northern England and the Borders | Scotland
RING = 550                       # km: how much deeper the low is than its surroundings at this distance
CLEAR = 4.0                      # hPa: less than this near the UK is not a clear low


def km(lon1, lat1, lon2, lat2):
    a = np.radians
    return 6371 * np.hypot(a(lon2 - lon1) * np.cos(a((lat1 + lat2) / 2)), a(lat2 - lat1))


def lows(p, lon, lat):
    """Every low on one map: [lon, lat, pressure, depth under its surroundings]."""
    s = gaussian_filter(p, 1.2, mode="nearest")
    ys, xs = np.where((s == minimum_filter(s, size=(7, 11), mode="nearest")))
    gx, gy = np.meshgrid(lon, lat)
    out = []
    for y, x in zip(ys, xs):
        if not (1 <= y < len(lat) - 1 and 1 <= x < len(lon) - 1):
            continue
        d = km(lon[x], lat[y], gx, gy)
        near = d < 170
        ring = (d > RING - 60) & (d < RING + 60)
        # between grid points, so that a track is not a staircase
        fx = (s[y, x - 1] - s[y, x + 1]) / (2 * (s[y, x - 1] - 2 * s[y, x] + s[y, x + 1]) + 1e-9)
        fy = (s[y - 1, x] - s[y + 1, x]) / (2 * (s[y - 1, x] - 2 * s[y, x] + s[y + 1, x]) + 1e-9)
        out.append([lon[x] + np.clip(fx, -.5, .5) * (lon[1] - lon[0]), lat[y] + np.clip(fy, -.5, .5) * (lat[1] - lat[0]), float(p[near].min()), float(s[ring].mean() - s[y, x])])
    return out


def tracks(fields, hours, lon, lat):
    """Joins the lows of successive maps. A track may miss one map."""
    done, live = [], []
    for k, h in enumerate(hours):
        found = lows(fields[k], lon, lat)
        pairs = []
        for i, t in enumerate(live):
            h0, x0, y0 = t[-1][0], t[-1][1], t[-1][2]
            gap = h - h0
            vx, vy = (0, 0) if len(t) < 2 else ((x0 - t[-2][1]) / (h0 - t[-2][0]), (y0 - t[-2][2]) / (h0 - t[-2][0]))
            for j, f in enumerate(found):
                a, b = km(x0 + .8 * vx * gap, y0 + .8 * vy * gap, f[0], f[1]), km(x0, y0, f[0], f[1])
                if b < 250 + 95 * gap and a < 220 + 60 * gap:
                    pairs.append((a + 25 * abs(f[2] - t[-1][3]), i, j))
        used_t, used_f = set(), set()
        for _, i, j in sorted(pairs):
            if i not in used_t and j not in used_f:
                used_t.add(i); used_f.add(j); live[i].append([h, *found[j]])
        step = hours[1] - hours[0]
        done += [t for t in live if h - t[-1][0] > step]
        live = [t for t in live if h - t[-1][0] <= step] + [[[h, *f]] for j, f in enumerate(found) if j not in used_f]
    return [t for t in done + live if len(t) >= 3]


def crossing(t, x=CROSS):
    """(hour, lat) where the track last goes east over this longitude, or None."""
    for a, b in zip(t[-2::-1], t[:0:-1]):
        if a[1] < x <= b[1]:
            f = (x - a[1]) / (b[1] - a[1])
            return a[0] + f * (b[0] - a[0]), a[2] + f * (b[2] - a[2])
    return None


def near_uk(t):
    return [p for p in t if -13 <= p[1] <= 4 and 47.5 <= p[2] <= 62.5]


def classify(fields, hours, lon, lat, first=0):
    """hours: from the start of the window. first: a low that is already near the UK before this hour is an older one.
    Returns (scenario, track or None, crossing or None)."""
    best, score = None, -1e9
    for t in tracks(fields, hours, lon, lat):
        n = [p for p in near_uk(t) if p[0] >= first]
        if not n or t[0][1] > (-8 if t[0][0] < 12 else CROSS):     # it must come from the west, or form there
            continue
        s = max(p[4] for p in n) + (3 if crossing(t) else 0) + min(4, len(n) * .5)
        if s > score:
            best, score = t, s
    if best is None:
        return "none", None, None
    c = crossing(best)
    depth = max(p[4] for p in near_uk(best) if p[0] >= first)
    if depth < CLEAR:
        return "none", best, c
    if c is None:
        last = best[-1]
        if last[1] > CROSS:
            return "none", best, None
        # still west of the UK at the end, or it filled there: where it was going
        la = last[2]
    else:
        la = c[1]
    return SCENARIOS[int(np.searchsorted(EDGES, la))], best, c
