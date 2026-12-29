CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied INTEGER);
INSERT INTO schema_migrations VALUES(1, unixepoch());
CREATE TABLE aircraft(
 hex TEXT PRIMARY KEY, first INTEGER, last INTEGER, sightings INTEGER,
 reg TEXT, type TEXT, model TEXT, operator TEXT, military INTEGER
);
CREATE INDEX recent_aircraft ON aircraft(last DESC,hex);
CREATE INDEX registrations ON aircraft(reg COLLATE NOCASE);
CREATE TABLE sessions(
 id INTEGER PRIMARY KEY, hex TEXT REFERENCES aircraft, flight TEXT, operator TEXT,
 first INTEGER, last INTEGER, highest INTEGER, fastest REAL, positions INTEGER DEFAULT 0
);
CREATE INDEX hex_session ON sessions(hex,id DESC);
CREATE INDEX recent_sessions ON sessions(first DESC,id DESC);
CREATE INDEX end_sessions ON sessions(last DESC,id DESC);
CREATE INDEX callsigns ON sessions(flight COLLATE NOCASE);
CREATE TABLE points(
 session INTEGER REFERENCES sessions, ts INTEGER, lat REAL, lon REAL,
 alt, gs REAL, track REAL, rate INTEGER, squawk TEXT, rssi REAL, source TEXT,
 PRIMARY KEY(session,ts)
) WITHOUT ROWID;
CREATE INDEX timeline ON points(ts);
CREATE TABLE events(session INTEGER REFERENCES sessions,ts INTEGER,kind TEXT,detail TEXT);
CREATE INDEX event_session ON events(session,ts);
CREATE TABLE samples(ts INTEGER PRIMARY KEY, aircraft INTEGER, messages REAL, signal REAL, noise REAL);
CREATE TABLE rollups(period INTEGER,ts INTEGER, peak INTEGER, samples INTEGER, rates REAL, readings INTEGER,
 PRIMARY KEY(period,ts)) WITHOUT ROWID;
CREATE TABLE coverage(cell_lat INTEGER,cell_lon INTEGER,hits INTEGER,PRIMARY KEY(cell_lat,cell_lon)) WITHOUT ROWID;
CREATE TABLE status(id INTEGER PRIMARY KEY, ts INTEGER, state TEXT);
INSERT INTO status VALUES(1,0,'starting');
CREATE TABLE gaps(start INTEGER PRIMARY KEY,end INTEGER);
PRAGMA user_version=1;
