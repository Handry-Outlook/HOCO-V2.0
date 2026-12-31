"""Where the forecasters of Deutscher Wetterdienst mark the New Year low on their surface chart of the North Atlantic, every 6 hours.
The chart is a picture. Its lows are a "T" (Tief) that always has the same size, so it can be found; the map is polar stereographic,
upright at 10 E, and was fitted to the chart's own lines of latitude and longitude. The mark is about 70 km wide on the map, so a
position is good to about 30 km. The chart comes about 2 to 5 hours after its time, sometimes again with corrections."""
import datetime as dt, io, re, subprocess, sys, os
import numpy as np
from scipy.signal import fftconvolve
from sources import UTC, get, http
import track

URL = "https://opendata.dwd.de/weather/charts/analysis/"
NAME = re.compile(r'href="(Z__C_EDZW_(\d{14})_tka01%2Cana_bwkman_dwdna_O_000000_000000_(\d{12})_WV12\.png)"')
SIZE = (4389, 3114)
K, X0, Y0, LON0 = 6613.28, 2791.38, -617.18, 10.
NEAR = 300                           # km from the tracked low; further away it is another one
SURE = .68                           # a mark scores .73 to 1, anything else on the charts up to .62


def pixel(lon, lat):
    r, a = K * np.tan(np.radians(45 - lat / 2)), np.radians(lon - LON0)
    return X0 + r * np.sin(a), Y0 + r * np.cos(a)


def place(x, y):
    dx, dy = x - X0, y - Y0
    return float(LON0 + np.degrees(np.arctan2(dx, dy))), float(90 - 2 * np.degrees(np.arctan(np.hypot(dx, dy) / K)))


# the letter, 39 x 41 pixels, in a frame; and the space on both sides of its stem, which must not be black
LETTER, SPACE = np.zeros((49, 47)), np.zeros((49, 47))
LETTER[4:12, 4:43] = LETTER[4:45, 18:29] = 1
SPACE[14:45, 4:16] = SPACE[14:45, 31:43] = 1


def marks(a):
    """Every T on a picture (height x width x 3): [(score, x, y)]"""
    a = a.astype(np.int16)
    black, front = (a.max(2) < 60).astype(float), (a.max(2) - a.min(2) > 110).astype(float)      # fronts are drawn over the letter
    f = lambda m, k: fftconvolve(m, k[::-1, ::-1], "same")
    seen = np.maximum(LETTER.sum() - f(front, LETTER), LETTER.sum() * .5)
    s, out = f(black, LETTER) / seen - f(black, SPACE) / SPACE.sum(), []
    while s.max() >= SURE:
        y, x = np.unravel_index(s.argmax(), s.shape)
        out.append((float(s[y, x]), int(x), int(y)))
        s[max(0, y - 25):y + 26, max(0, x - 25):x + 26] = 0
    return out


def read(png, near):
    """The mark closest to near = (lon, lat) -> (lon, lat) or None"""
    try:
        from PIL import Image
    except ImportError:              # a job that started before Pillow was on the list
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-r", os.path.join(os.path.dirname(os.path.abspath(__file__)), "requirements.txt")], check=True)
        from PIL import Image
    im = Image.open(io.BytesIO(png))
    if im.size != SIZE:
        raise ValueError(f"the chart has another size, {im.size}")
    x, y = pixel(*near)
    r = 330                          # pixels: over 500 km
    x0, y0 = int(max(0, x - r)), int(max(0, y - r))
    box = (x0, y0, int(min(SIZE[0], x + r)), int(min(SIZE[1], y + r)))
    if box[2] - x0 < 60 or box[3] - y0 < 60:
        return None
    all_ = [place(x0 + mx, y0 + my) for _, mx, my in marks(np.asarray(im.crop(box).convert("RGB")))]
    all_ = sorted((track.km(*near, *p), p) for p in all_)
    return all_[0][1] if all_ and all_[0][0] <= NEAR else None


def update(old, start, where):
    """old and the result: [[hour, lon, lat, when the chart was issued], ...]; lon is None when the chart does not mark the low.
    where(hour) -> (lon, lat) of the tracked low, or None"""
    got, new = {p[0]: p for p in old}, {}
    for name, issued, t in NAME.findall(http().get(URL, timeout=25).text):
        h = (dt.datetime.strptime(t, "%Y%m%d%H%M").replace(tzinfo=UTC) - start).total_seconds() / 3600
        if h >= 0 and h == int(h) and issued > max(got.get(int(h), [0, 0, 0, ""])[3], new.get(int(h), ("",))[0]):
            new[int(h)] = issued, name
    for h, (issued, name) in sorted(new.items()):
        near = where(h)
        if near is None:
            continue
        try:
            p = read(get(URL + name, tries=3), near)
            got[h] = [h, *(np.round(p, 2).tolist() if p else (None, None)), issued]
        except Exception as x:
            print(f"::warning::chart {h}: {type(x).__name__} {x}")
    return [got[h] for h in sorted(got)]
