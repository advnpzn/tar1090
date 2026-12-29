import time
from typing import Annotated

import apsw
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Path, Query
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from .db import connect

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(GZipMiddleware, minimum_size=1024)
api = APIRouter(prefix="/api/v1")


@app.middleware("http")
async def fresh(request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(apsw.Error)
async def unavailable(request, exc):
    return JSONResponse({"detail": "Archive unavailable or query too broad"}, 503)


def connection():
    db = connect(readonly=True)
    deadline = time.monotonic() + 5
    db.set_progress_handler(lambda: time.monotonic() > deadline, 10000)
    db.row_trace = lambda cursor, values: dict(
        zip((c[0] for c in cursor.get_description()), values)
    )
    try:
        yield db
    finally:
        db.close()


DB = Annotated[apsw.Connection, Depends(connection)]
Hex = Annotated[str, Path(pattern="^~?[a-fA-F0-9]{6}$")]
Timestamp = Annotated[int, Query(ge=0, le=4102444800)]
Limit = Annotated[int, Query(ge=1, le=500)]
Search = Annotated[str, Query(max_length=64)]
SessionId = Annotated[int, Path(ge=1, le=9223372036854775807)]
Cursor = Annotated[int, Query(ge=0, le=9223372036854775807)]


def one(db, sql, args=()):
    row = db.execute(sql, args).fetchone()
    if not row:
        raise HTTPException(404, "No record")
    return row


def page(cursor, limit):
    rows = list(cursor)
    return {"items": rows[:limit], "more": len(rows) > limit}


@api.get("/health")
def health(db: DB):
    row = one(db, "SELECT ts,state FROM status")
    if row["state"] == "recording" and time.time() - row["ts"] > 20:
        row["state"] = "delayed"
    return row


@api.get("/history/availability")
def availability(db: DB, start: Timestamp = 0, end: Timestamp = 4102444800):
    return {
        **one(
            db,
            "SELECT (SELECT min(first) FROM sessions) AS first, ts AS last FROM status",
        ),
        "gaps": list(
            db.execute(
                "SELECT * FROM gaps WHERE start<? AND end>? ORDER BY start DESC LIMIT 500",
                (end, start),
            )
        ),
    }


def search(q, fields):
    token = (
        "%" + q.strip().replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%"
    )
    return (
        (
            " AND (" + " OR ".join(f"{f} LIKE ? ESCAPE '!'" for f in fields) + ")",
            [token] * len(fields),
        )
        if q
        else ("", [])
    )


@api.get("/aircraft")
def aircraft(
    db: DB, q: Search = "", limit: Limit = 50, before: Cursor = 9223372036854775807
):
    where, params = search(q, ["hex", "type", "model", "reg", "operator"])
    return page(
        db.execute(
            f"SELECT rowid AS id,* FROM aircraft WHERE rowid<? {where} ORDER BY rowid DESC LIMIT ?",
            (before, *params, limit + 1),
        ),
        limit,
    )


@api.get("/aircraft/{code}")
def profile(db: DB, code: Hex):
    key = (code.lower(),)
    return {
        **one(db, "SELECT * FROM aircraft WHERE hex=?", key),
        **one(
            db,
            "SELECT max(highest) highest,max(fastest) fastest,max(last-first) longest FROM sessions WHERE hex=?",
            key,
        ),
        "frequency": list(
            db.execute(
                "SELECT first/86400*86400 ts,count(*) count FROM sessions WHERE hex=? GROUP BY 1 ORDER BY 1 DESC LIMIT 365",
                key,
            )
        ),
    }


FIELDS = "s.*,a.reg,a.type,a.model,a.military"
JOIN = "sessions s JOIN aircraft a USING(hex)"


@api.get("/flights")
def flights(
    db: DB,
    q: Search = "",
    start: Timestamp = 0,
    end: Timestamp = 4102444800,
    limit: Limit = 50,
    before: Cursor = 9223372036854775807,
):
    where, params = search(
        q, ["s.hex", "s.flight", "a.type", "a.reg", "s.operator", "a.model"]
    )
    return page(
        db.execute(
            f"""SELECT {FIELDS} FROM {JOIN} WHERE s.id<? AND s.last>=? AND s.first<? {where}
        ORDER BY s.id DESC LIMIT ?""",
            (before, start, end, *params, limit + 1),
        ),
        limit,
    )


@api.get("/aircraft/{code}/sessions")
def sightings(
    db: DB, code: Hex, before: Cursor = 9223372036854775807, limit: Limit = 50
):
    return page(
        db.execute(
            f"SELECT {FIELDS} FROM {JOIN} WHERE s.hex=? AND s.id<? ORDER BY s.id DESC LIMIT ?",
            (code.lower(), before, limit + 1),
        ),
        limit,
    )


@api.get("/flights/{sid}")
def session(db: DB, sid: SessionId):
    return {
        **one(db, f"SELECT {FIELDS} FROM {JOIN} WHERE s.id=?", (sid,)),
        "events": list(
            db.execute(
                "SELECT * FROM events WHERE session=? ORDER BY ts LIMIT 500", (sid,)
            )
        ),
    }


@api.get("/flights/{sid}/track")
def track(db: DB, sid: SessionId, after: Timestamp = 0):
    return page(
        db.execute(
            "SELECT * FROM points WHERE session=? AND ts>? ORDER BY ts LIMIT 5001",
            (sid, after),
        ),
        5000,
    )


@api.get("/playback")
def playback(
    db: DB, start: Timestamp, end: Timestamp, after: Timestamp = 0, sid: Cursor = 0
):
    if not 0 < end - start <= 900:
        raise HTTPException(422, "Choose up to 15 minutes")
    return page(
        db.execute(
            """SELECT p.*,s.hex,s.flight,a.type,a.reg,s.operator,a.military FROM points p
      JOIN sessions s ON s.id=p.session JOIN aircraft a USING(hex)
      WHERE p.ts>=? AND p.ts<? AND (p.ts,p.session)>(?,?) ORDER BY p.ts,p.session LIMIT 10001""",
            (start, end, after, sid),
        ),
        10000,
    )


@api.get("/statistics/summary")
def summary(db: DB, start: Timestamp = 0, end: Timestamp = 4102444800):
    args = (start, end)
    result = one(
        db,
        """SELECT count(*) sessions,count(distinct hex) aircraft,max(highest) highest,
       max(fastest) fastest,max(last-first) longest FROM sessions WHERE first>=? AND first<?""",
        args,
    )
    for key, col in [
        ("types", "a.type"),
        ("operators", "s.operator"),
        ("registrations", "a.reg"),
        ("altitudes", "cast(s.highest/5000 as integer)*5000"),
    ]:
        result[key] = list(
            db.execute(
                f"""SELECT {col} name,count(*) count FROM {JOIN}
        WHERE s.first>=? AND s.first<? AND {col} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 10""",
                args,
            )
        )
    return result


@api.get("/statistics/traffic")
def traffic(db: DB, start: Timestamp = 0, end: Timestamp = 4102444800):
    period = 3600 if end - start <= 31 * 86400 else 86400
    return list(
        db.execute(
            """SELECT ts,peak,round(rates/nullif(readings,0),1) rate,samples FROM rollups
        WHERE period=? AND ts>=? AND ts<? ORDER BY ts DESC LIMIT 5000""",
            (period, start - start % period, end),
        )
    )


@api.get("/statistics/receiver")
def receiver(db: DB, start: Timestamp = 0, end: Timestamp = 4102444800):
    return list(
        db.execute(
            "SELECT * FROM samples WHERE ts>=? AND ts<? ORDER BY ts DESC LIMIT 360",
            (start, end),
        )
    )


@api.get("/statistics/coverage")
def coverage(db: DB):
    return list(
        db.execute(
            "SELECT cell_lat/20.0 lat,cell_lon/20.0 lon,hits FROM coverage ORDER BY hits DESC LIMIT 20000"
        )
    )


@api.get("/aircraft/{code}/photo")
def aircraft_photo(db: DB, code: Hex):
    from .photos import photo

    one(db, "SELECT hex FROM aircraft WHERE hex=?", (code.lower(),))
    try:
        item = (
            photo(code.upper(), int(time.time() // 3600))
            if not code.startswith("~")
            else None
        )
    except BlockingIOError:
        raise HTTPException(429, "Try again later") from None
    return {"photos": [item] if item else []}


@api.get("/history/next")
def next_point(db: DB, after: Timestamp):
    return one(db, "SELECT min(ts) ts FROM points WHERE ts>?", (after,))


app.include_router(api)
