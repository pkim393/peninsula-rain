"""Work out road flooding chances for 101 and 280 from the newest forecast.   python update.py OUT.json

Rain so far: NOAA radar. Rain to come: the newest 6-hourly run of the Weather Service's National Blend of Models,
or the one before if that is not all out. A model fitted on past storms turns rain into the chance that someone
reports road flooding. Exits with an error, and writes nothing, if the data is incomplete.
An estimate for personal use, not a safety warning. Run by .github/workflows/flooding.yml.
"""
import gzip, json, sys, time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
import eccodes as ec, httpx, numpy as np
from pyproj import Proj

HERE, H = Path(__file__).parent, timedelta(hours=1)
NBM, MRMS = "https://noaa-nbm-grib2-pds.s3.amazonaws.com", "https://noaa-mrms-pds.s3.amazonaws.com/CONUS/MultiSensor_QPE_01H_Pass2_00.00"
SHAPE = (.07, .12, .19, .30, .19, .13)  # typical hours inside a wet 6-hour block: heaviest hour 30%, three hours 68%
client = httpx.Client(timeout=40, limits=httpx.Limits(max_connections=12))


def get(url, span=None):
    for a in range(5):
        try:
            r = client.get(url, headers={"Range": f"bytes={span[0]}-{span[1]}"} if span else {})
            if r.status_code == 404: return None
            if r.status_code in (200, 206): return r.content
        except httpx.TransportError: pass
        time.sleep(1.5 ** a)
    raise RuntimeError(f"no answer from {url}")


def blend(run, first, last, M):
    """Rain in mm for hours first to last of a run at every mile."""
    u = f"{NBM}/blend.{run:%Y%m%d}/{run:%H}/core/blend.t{run:%H}z.core.f{last:03d}.co.grib2"
    want = f"{first - 1}-{last} hour acc fcst"
    lines = [x.split(":") for x in get(u + ".idx").decode().splitlines()]
    for p, q in zip(lines, lines[1:]):
        if p[3] == "APCP" and p[5] == want and not any(p[6:]):
            m = ec.codes_new_from_message(get(u, (int(p[1]), int(q[1]) - 1))); g = lambda k: ec.codes_get(m, k)
            v = ec.codes_get_values(m).reshape(g("Ny"), g("Nx")); v[1::2] = v[1::2, ::-1]  # every other row is stored backwards
            P = Proj(proj="lcc", lat_1=g("Latin1InDegrees"), lat_2=g("Latin2InDegrees"), lat_0=g("LaDInDegrees"), lon_0=g("LoVInDegrees"), R=6371200)
            x0, y0 = P(g("longitudeOfFirstGridPointInDegrees"), g("latitudeOfFirstGridPointInDegrees")); x, y = P(M["lon"], M["lat"]); d = g("DxInMetres")
            out = v[np.rint((np.array(y) - y0) / d).astype(int), np.rint((np.array(x) - x0) / d).astype(int)]; ec.codes_release(m)
            if not (np.isfinite(out).all() and (out >= 0).all() and (out < 300).all()): raise RuntimeError(f"impossible rain in {u}")
            return out
    raise RuntimeError(f"no {want} in {u}")


def radar(t, M):
    b = get(f"{MRMS}/{t:%Y%m%d}/MRMS_MultiSensor_QPE_01H_Pass2_00.00_{t:%Y%m%d-%H}0000.grib2.gz")
    if b is None: return None
    m = ec.codes_new_from_message(gzip.decompress(b)); g = lambda k: ec.codes_get(m, k)
    v = ec.codes_get_values(m).reshape(g("Nj"), g("Ni")); la, lo = g("latitudeOfFirstGridPointInDegrees"), g("longitudeOfFirstGridPointInDegrees"); ec.codes_release(m)
    v = np.where(v < 0, np.nan, v); o = []
    for a, b in zip(M["lat"], M["lon"]):
        i, j = round((la - a) * 100), round((b % 360 - lo) * 100); o.append(np.nanmedian(v[i - 1:i + 2, j - 1:j + 2]))
    return np.array(o)


def main():
    M, D = json.loads((HERE / "model.json").read_text()), json.loads((HERE / "map.json").read_text())
    now = datetime.now(UTC).replace(tzinfo=None)
    start = (now - 6 * H).replace(hour=0, minute=0, second=0, microsecond=0) + 6 * H  # days run 06Z to 06Z, 10 PM to 10 PM in winter
    for run in (start + 18 * H, start + 12 * H, start + 6 * H, start):
        need = int((start + 48 * H - run) / H)
        steps = [(h, h) for h in range(1, 37)] + [(a + 1, a + 6) for a in range(36, need, 6)]
        if run > now: continue
        index = lambda s: get(f"{NBM}/blend.{run:%Y%m%d}/{run:%H}/core/blend.t{run:%H}z.core.f{s[1]:03d}.co.grib2.idx")
        with ThreadPoolExecutor(8) as p:  # files arrive over several minutes and not in order, so all must be there
            if all(p.map(index, steps)): break
    else: sys.exit("not updated: no full forecast run is out")
    with ThreadPoolExecutor(8) as p:
        fc = list(p.map(lambda s: blend(run, *s, M), steps))
        times = [start - 72 * H + (i + 1) * H for i in range(int((run - start) / H) + 72)]
        seen = list(p.map(lambda t: radar(t, M), times))
    gone = [t for t, v in zip(times, seen) if v is None or np.isnan(v).any()]
    if len(gone) > 6: sys.exit(f"not updated: {len(gone)} radar hours missing")
    rain = {t: v for t, v in zip(times, seen)}
    for t in gone:  # a few missing hours take the average of their neighbors
        near = [rain[x] for x in (t - H, t + H) if x in rain and x not in gone]; rain[t] = np.mean(near, 0) if near else np.zeros(len(M["lat"]))
    for (a, b), v in zip(steps, fc):
        for k, h in enumerate(range(a, b + 1)): rain[run + h * H] = v * (SHAPE[k] if b > a else 1)
    views = []
    for n, label in enumerate(("Today", "Tomorrow")):
        s = start + 24 * n * H; w = np.array([rain[s + (k + 1) * H] for k in range(24)]); before = np.sum([rain[s - k * H] for k in range(72)], 0)
        three = np.max([w[k:k + 3].sum(0) for k in range(22)], 0); raw = np.stack([w.max(0), three, w.sum(0), before], 1)
        odds = lambda z: 1 / (1 + np.exp(-z)); chance = 1 - (1 - odds(M["m"][0] + np.log1p(raw) @ M["m"][1:])) ** np.array(M["past"])
        A = np.array(M["areas"]); area = {}
        for c in M["cols"]:
            x = np.r_[[float(c == k) for k in M["cols"]], np.log1p(raw[A == c].mean(0))]; area[c] = round(float(odds(M["area"][0] + x @ np.array(M["area"][1:]))), 3)
        inch = [round(float(np.percentile(w.sum(0), q)) / 25.4, 2) for q in (10, 90)]
        iso = lambda t: t.isoformat() + "Z"
        views.append(dict(start=iso(s), end=iso(s + 24 * H), p=[round(float(x), 4) for x in chance], areas=area, inches=inch, rough=n == 1))
        print(label, iso(s), "rain", inch, "in; areas", area, "highest mile", round(float(chance.max()), 3))
    out = dict(run=run.isoformat() + "Z", gaps=bool(gone), days=views, map=D)
    Path(sys.argv[1]).write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print("written from the", out["run"], "forecast; radar hours missing:", len(gone))


if __name__ == "__main__":
    main()
