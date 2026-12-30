import gzip
import json
import logging
import re
import shutil
import time
from functools import lru_cache

from .db import CHUNKS, FEED, GIB, HTML, ROOT, connect


def reference():
    try:
        version = json.loads((HTML / "version.json").read_bytes())["databaseVersion"]
        return HTML / f"db-{version}"
    except (OSError, ValueError, KeyError):
        return HTML / "db"


DB = reference()
log = logging.getLogger(__name__)


@lru_cache(16)
def shard(key):
    try:
        return json.loads(gzip.decompress((DB / f"{key}.js").read_bytes()))
    except (OSError, ValueError, EOFError):
        return {}


@lru_cache(4096)
def metadata(code):
    key = code.upper()
    if not key.startswith("~"):
        for i in range(1, 7):
            data = shard(key[:i])
            if key[i:] in data:
                reg, kind, flags, model, *_ = data[key[i:]]
                return reg, kind, model, int(str(flags).startswith("1"))
            if key[: i + 1] not in data.get("children", []):
                break
    return None, None, None, 0


def unpack(row):
    if isinstance(row, dict):
        return row
    return dict(
        zip(
            (
                "hex",
                "alt_baro",
                "gs",
                "track",
                "lat",
                "lon",
                "seen_pos",
                "type",
                "flight",
                "messages",
            ),
            row,
        )
    )


def record(db, ts, a):
    code = str(a.get("hex", "")).lower()
    if not re.fullmatch("~?[a-f0-9]{6}", code) or (a.get("seen") or 0) > 10:
        return
    callsign = (a.get("flight") or "").strip().upper() or None
    op = shard("operators").get((callsign or "")[:3], {}).get("n")
    reg, kind, model, mil = metadata(code)
    prev = db.execute(
        "SELECT id,last FROM sessions WHERE hex=? ORDER BY id DESC LIMIT 1", (code,)
    ).fetchone()
    fresh = not prev or ts - prev[1] >= 900
    db.execute(
        """INSERT INTO aircraft VALUES(?,?,?,?,?,?,?,?,?)
        ON CONFLICT(hex) DO UPDATE SET last=excluded.last,sightings=sightings+excluded.sightings,
        reg=coalesce(excluded.reg,reg), type=coalesce(excluded.type,type),model=coalesce(excluded.model,model),
        operator=coalesce(excluded.operator,operator),military=excluded.military""",
        (code, ts, ts, int(fresh), reg, kind, model, op, mil),
    )
    if fresh:
        db.execute("INSERT INTO sessions(hex,first,last) VALUES(?,?,?)", (code, ts, ts))
        sid = db.last_insert_rowid()
    else:
        sid = prev[0]

    def event(kind, detail=None):
        db.execute("INSERT INTO events VALUES(?,?,?,?)", (sid, ts, kind, detail))

    if fresh:
        event("Detected")
    elif ts - prev[1] > 60:
        db.execute(
            "INSERT INTO events VALUES(?,?,?,NULL)", (sid, prev[1] + 60, "Signal lost")
        )
        event("Reacquired")
    alt = a.get("alt_baro", a.get("altitude", a.get("alt_geom")))
    gs = a.get("gs")
    numeric = alt if isinstance(alt, (int, float)) else None
    db.execute(
        """UPDATE sessions SET last=?,flight=coalesce(?,flight),operator=coalesce(?,operator),
      highest=CASE WHEN highest IS NULL OR ?>highest THEN ? ELSE highest END,
      fastest=CASE WHEN fastest IS NULL OR ?>fastest THEN ? ELSE fastest END WHERE id=?""",
        (ts, callsign, op, numeric, numeric, gs, gs, sid),
    )
    lat, lon = a.get("lat"), a.get("lon")
    if (
        lat is None
        or lon is None
        or not (-90 <= lat <= 90 and -180 <= lon <= 180)
        or (a.get("seen_pos") or 0) > 15
    ):
        lat = lon = None
    source = (
        "mlat"
        if "lat" in (a.get("mlat") or [])
        else "tisb"
        if "lat" in (a.get("tisb") or [])
        else a.get("type") or "adsb"
    )
    values = (
        lat,
        lon,
        alt,
        gs,
        a.get("track"),
        a.get("baro_rate", a.get("geom_rate")),
        a.get("squawk"),
    )
    last = db.execute(
        "SELECT lat,lon,alt,gs,track,rate,squawk,ts FROM points WHERE session=? ORDER BY ts DESC LIMIT 1",
        (sid,),
    ).fetchone()
    if last and last[:7] == values:
        return
    if (
        last
        and last[2] is not None
        and alt is not None
        and (last[2] == "ground") != (alt == "ground")
    ):
        event("Ground" if alt == "ground" else "Airborne")
    if values[6] in ("7500", "7600", "7700") and (not last or last[6] != values[6]):
        event("Squawk", values[6])
    db.execute(
        "INSERT INTO points VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        (sid, ts, *values, a.get("rssi"), source),
    )
    if lat is not None:
        db.execute("UPDATE sessions SET positions=positions+1 WHERE id=?", (sid,))
        db.execute(
            """INSERT INTO coverage VALUES(?,?,1) ON CONFLICT DO UPDATE SET hits=hits+1""",
            (round(lat * 20), round(lon * 20)),
        )


def ingest(db, frame, importing=False):
    ts = int(frame["now"])
    last = db.execute("SELECT ts FROM status").get
    if ts <= last:
        return
    if last and ts - last > 20:
        db.execute("INSERT INTO gaps VALUES(?,?)", (last, ts))
    active = 0
    for row in frame["aircraft"]:
        item = unpack(row)
        record(db, ts, item)
        if (item.get("seen") or 0) < 60:
            active += 1
    if not importing and ts // 10 > last // 10:
        try:
            stats = json.loads((FEED / "stats.json").read_bytes())["last1min"]
            rate = stats["messages"] / max(1, stats["end"] - stats["start"])
            # Network-only readsb counts messages without local SDR power data.
            local = stats.get("local") or {}
        except (OSError, ValueError, KeyError):
            rate, local = None, {}
        db.execute(
            "INSERT INTO samples VALUES(?,?,?,?,?)",
            (ts, active, rate, local.get("signal"), local.get("noise")),
        )
        for period in [3600, 86400]:
            db.execute(
                """INSERT INTO rollups VALUES(?,?,?,1,?,?) ON CONFLICT DO UPDATE SET peak=max(peak,excluded.peak),
             samples=samples+1,rates=rates+excluded.rates,readings=readings+excluded.readings""",
                (period, ts - ts % period, active, rate or 0, int(rate is not None)),
            )
    db.execute(
        "UPDATE status SET ts=?, state=?",
        (ts, "importing" if importing else "recording"),
    )


def backfill(db, root=CHUNKS):
    try:
        names = json.loads((root / "chunks.json").read_bytes())["chunks_all"]
    except (ValueError, OSError, KeyError):
        return
    for name in names:
        if not re.fullmatch(r"(chunk_[0-9]+|current_(small|large))[.]gz", name):
            continue
        try:
            frames = json.loads(gzip.decompress((root / name).read_bytes()))["files"]
        except (ValueError, OSError, EOFError):
            continue
        with db:
            for frame in sorted(frames, key=lambda f: f["now"]):
                ingest(db, frame, True)


def pause(free, paused):
    return free < (20 if paused else 10) * GIB


def run():
    db = connect()
    paused = db.execute("SELECT state FROM status").get == "paused"
    pending = True
    while True:
        start = time.monotonic()
        free = shutil.disk_usage(ROOT).free
        if free < 50 * GIB and int(time.time()) % 300 == 0:
            log.warning("Low archive space: %d GiB", free // GIB)
        if pause(free, paused):
            if not paused:
                db.execute("UPDATE status SET state='paused'")
            paused = True
            time.sleep(60)
            continue
        if paused:
            pending = True
        paused = False
        if pending:
            backfill(db)
            pending = False
        try:
            frame = json.loads((FEED / "aircraft.json").read_bytes())
            with db:
                ingest(db, frame)
        except (OSError, ValueError, KeyError, TypeError):
            log.exception("Decoder observation unavailable")
        time.sleep(max(0.05, 1 - time.monotonic() + start))


if __name__ == "__main__":
    run()
