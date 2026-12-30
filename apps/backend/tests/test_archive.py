import gzip
import json

from fastapi.testclient import TestClient

from sky import api, recorder
from sky.db import GIB, backup, connect


def frame(ts, **data):
    return {
        "now": ts,
        "aircraft": [
            {
                "hex": "abc123",
                "flight": " SKY42 ",
                "lat": 12,
                "lon": 79,
                "alt_baro": 30000,
                **data,
            }
        ],
    }


def test_database(tmp_path, monkeypatch):
    db = connect(tmp_path)
    monkeypatch.setattr(recorder, "FEED", tmp_path)
    monkeypatch.setattr(api, "connect", lambda readonly: connect(tmp_path, readonly))
    with db:
        for t in [100, 101, 101, 99]:
            recorder.ingest(db, frame(t))
        recorder.ingest(db, frame(102, lat=13, squawk="7700"))
        recorder.ingest(db, frame(200, alt_baro="ground"))
        recorder.ingest(db, frame(1100, lat=None))
    assert db.execute("select count(*) from points").get == 4
    assert db.execute("select sightings from aircraft").get == 2
    assert db.execute("select count(*) from events").get == 6
    client = TestClient(api.app)

    def get(url):
        r = client.get("/api/v1/" + url)
        assert r.status_code == 200, r.text
        return r.json()

    assert get("flights?q=sky42&limit=1")["more"]
    assert not get("flights?q=%25")["items"]
    assert get("flights/1")["positions"] == 3
    assert get("flights/1/track")["items"][2]["alt"] == "ground"
    assert get("playback?start=100&end=103")["items"][1]["ts"] == 102
    assert get("statistics/summary")["sessions"] == 2
    assert len(get("aircraft/abc123/sessions")["items"]) == 2
    assert get("aircraft/abc123")["highest"] == 30000
    for url in (
        "aircraft",
        "statistics/receiver",
        "statistics/traffic",
        "statistics/coverage",
        "history/availability",
        "health",
    ):
        assert get(url)
    assert client.get("/api/v1/playback?start=0&end=901").status_code == 422
    assert client.post("/api/v1/aircraft").status_code == 405
    assert client.get("/api/v1/flights/999").status_code == 404
    monkeypatch.setattr(
        "sky.db.shutil.disk_usage", lambda root: type("Usage", (), {"free": 50 * GIB})
    )
    backup(tmp_path)
    import apsw

    restored = apsw.Connection(str(next((tmp_path / "backups").glob("*.db"))))
    assert restored.execute("select count(*) from points").get == 4


def test_network_and_local_receiver_stats(tmp_path, monkeypatch):
    db = connect(tmp_path)
    monkeypatch.setattr(recorder, "FEED", tmp_path)
    path = tmp_path / "stats.json"
    stats = {"start": 40, "end": 100, "messages": 90, "remote": {"modes": 100}}
    path.write_text(json.dumps({"last1min": stats}))
    recorder.ingest(db, frame(100))
    stats.update(messages=0, local={"signal": -18, "noise": -34})
    path.write_text(json.dumps({"last1min": stats}))
    recorder.ingest(db, frame(110))
    assert list(
        db.execute("SELECT messages,signal,noise FROM samples ORDER BY ts")
    ) == [
        (1.5, None, None),
        (0, -18, -34),
    ]
    assert db.execute("SELECT rates,readings FROM rollups WHERE period=3600").get == (
        1.5,
        2,
    )


def test_import(tmp_path):
    db = connect(tmp_path)
    (tmp_path / "chunks.json").write_text('{"chunks_all":["current_small.gz"]}')
    (tmp_path / "current_small.gz").write_bytes(
        gzip.compress(
            json.dumps(
                {
                    "files": [
                        {
                            "now": 300,
                            "aircraft": [
                                ["abcd12", 200, 4, 5, 0, 0, 0, None, "J20", 3]
                            ],
                        }
                    ]
                }
            ).encode()
        )
    )
    for _ in range(2):
        recorder.backfill(db, tmp_path)
    assert db.execute("select count(*) from points").get == 1
    assert recorder.pause(9 * GIB, False)
    assert recorder.pause(19 * GIB, True)
    assert not recorder.pause(21 * GIB, True)
