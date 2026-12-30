# Sky

Sky is a Svelte 5 aircraft explorer for a single ADS-B receiver. It ships with an independent Python recorder, a read-only FastAPI archive, and a web build served by Lighttpd. See [Sky](https://sky.advnpzn.dev/) and [the preview](https://sky.advnpzn.dev/next/).

## Interface

Sky uses the [Material 3 component reference](https://m3.material.io/components) and [Material Web](https://m3.material.io/develop/web). The app keeps top navigation on desktop and a bottom navigation bar and resizable sheet on phones. Sky shows connection problems in the Live view. Settings includes receiver and archive diagnostics.

On phones, Live opens with the map filling the space between the header and navigation. Tap **Live aircraft** to open the list or drag the button up for a partial view. Drag the panel handle down or tap the down arrow to hide it. Reopening the panel preserves the selected flight and playback position.

The compass follows the map bearing. Tap it to return to north. Sky respects reduced motion. Map credits are in **Settings > About Sky**, with linked OpenMapTiles and OpenStreetMap credits in the map corner.

Touch browsers with vibration support have a **Haptic feedback** preference. On iPhones with WebKit switch support, **Switch haptics** uses native switches so the browser can provide feedback on direct taps. The hardware and the device's system settings determine whether feedback is felt.

Under **Settings > Theme color**, choose Violet, Blue, Teal, Green, Amber or Rose. Sky saves the color on this device separately from the System, Light or Dark appearance setting. Violet is the default. The palettes in `apps/sky/src/ui/palettes.ts` also control the selected aircraft ring.

The theme is in `apps/sky/src/ui/theme.css`. It defines light and dark color roles, typography and component tokens. The local Google Sans variable font uses optical size 18 for headings and 17 for the Google Sans Text body style. The browser preloads the Latin subset and can load the full font for other scripts. Material Symbols are bundled as individual rounded SVGs. The font and Material license files ship in `apps/sky/public`.

Register individual Material Web controls in `src/ui/material.ts`. Svelte components handle navigation, map controls, segmented buttons and tooltips. Dialogs use Bits UI for keyboard focus and dismissal. The browser provides the date, time and replay speed pickers. Altitude colors stay consistent across themes.

## Receiver requirements

The deployment scripts target this Debian 13 Pi with the stock tar1090 Lighttpd socket on port 8504, tar1090 writing chunks in /run/tar1090 and tar1090-db under /usr/local/share/tar1090/html. They use sudo, systemd, Python 3.13 at /usr/bin/python3, uv, Node 24 or newer and pnpm 10.34.10. Check local paths before installing on a different host.

The Pi runs [stream1090](https://github.com/mgrone/stream1090) on its RTL-SDR. It sends timestamped messages over a private Unix socket to [readsb](https://github.com/wiedehopf/readsb). The decoder publishes one-second JSON in `/run/readsb`. Systemd creates `/run/dump1090-fa` as a compatibility link so the recorder, history and existing web routes use the same data. Sky records message rates from both decoder formats. Receiver-wide signal and noise are unavailable in readsb network mode. Existing values remain in the archive.

The existing `fr24feed` service connects to readsb using Beast TCP at `127.0.0.1:30005`. Its sharing key stays in `/etc/fr24feed.ini`. Leave the receiver type set to `beast-tcp` so only stream1090 opens the dongle. Follow the [receiver deployment notes](deploy/receiver/README.md) for boot checks, building the binaries and rollback.

The original shell installer downloads upstream code and can replace the socket configuration. Use the Sky commands below for this fork. The stock HTML, static reference database and history generator remain installed.

## Build and test

From the checkout root, run

```sh
cd apps/backend
uv sync --locked --python /usr/bin/python3
uv run pytest -q
uv run ruff check sky tests
cd ../sky
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
CHROMIUM_PATH=/usr/bin/chromium node test-browser.mjs
CHROMIUM_PATH=/usr/bin/chromium node test-mobile.mjs
```

For a development archive, set SKY_DATA to a private directory outside the web root in both terminals. Set SKY_FEED, SKY_CHUNKS and SKY_HTML to override the receiver paths. Never point a development recorder at the production database.

```sh
cd apps/backend
export SKY_DATA="$PWD/../../.sky-data"
uv run python -m sky.recorder
# In another terminal with the same working directory and SKY_DATA
uv run uvicorn sky.api:app --host 127.0.0.1 --port 8755
```

Run pnpm dev from apps/sky. The development proxy uses the local receiver and API. On the installed Pi use the running services instead of starting extra instances. The opt-in smoke test uses real receiver history and external map and photo services. Set SKY_FLIGHT to a recorded callsign and run pnpm e2e. Set SKY_URL to a deployed URL ending with a slash to check it instead. Run node benchmark.mjs to compare first visible list rows on this host using synthetic aircraft. This excludes WebGL and remote assets.

## Release and rollback

Build the frontend first. Run the following from the repository root.

```sh
deploy/install-backend.sh
deploy/web.sh preview
curl -fsS http://127.0.0.1:8504/api/v1/health
```

The backend installer runs tests, creates a dedicated service user, backs up any existing archive, installs a versioned backend, and enables the services. The preview command enables mod_proxy and adds /api/v1/ and /next/ on the 8504 socket. It saves the original configuration in /opt/sky/original.conf. Test the preview before running the promotion command.

```sh
deploy/web.sh live
```

The current build is served through /opt/sky/current on port 8504 and at /tar1090/ on port 80 when the stock 88-tar1090.conf is installed. The LAN route keeps the data, reference database and API under /tar1090/. The first promotion saves the original LAN configuration in /opt/sky/original-local.conf. Frontend updates only need the build and the two web.sh commands. The recorder and SQLite database stay in place.

To return to the previous Sky build and Lighttpd configuration after an update run deploy/web.sh rollback. To restore the original tar1090 sites and remove the preview and public API routes run deploy/web.sh legacy. Recording continues in both cases. Use the preview command again before promoting from legacy. Keep custom Lighttpd changes in sync with the stored templates since the scripts render from those copies. After promotion, the benchmark needs TAR1090_URL pointing to a separate stock tar1090 instance on 127.0.0.1.

The hostname-specific Cloudflare cache rule bypasses live data, rolling history, configuration, entry documents and the API. Keep browser TTL set to respect origin headers on those paths. Only hashed Sky assets receive a year-long immutable header. Do not apply a cache-everything rule to the receiver.

## Data and maintenance

Sky archives all observed flight sessions, including detections without positions. Times in the API are Unix seconds in UTC. The UI renders local time. The recorder imports the available compressed snapshots on startup and then samples once per second. The snapshot timestamp is the observation time. Repeated position and telemetry combinations are skipped. A gap of 15 minutes starts a new session. A session describes receiver contact, not a whole journey. Historical route and arrival guesses are not recorded. Short gaps in decoder availability and older history outside the import window cannot be reconstructed.

All archived records are publicly readable. The API listens on loopback only and provides no write routes. With **Aircraft photos and routes** enabled, visible tiles and aircraft details request Planespotters thumbnails for previously observed identifiers. The browser shares photo metadata across views, prioritizes the selected flight and skips queued tiles that have scrolled out of view. Each photographer credit links to the original photo. Selecting a live aircraft can also request a reported route by callsign from ADSBdb. The Settings panel disables both features locally. Configure the default center and provider flags in apps/sky/public/sky-config.json before building. Receiver coordinates are not inferred. Preferences and saved aircraft are local to the browser.

```sh
systemctl status sky-recorder sky-api sky-backup.timer
journalctl -u sky-recorder -u sky-api -n 50
sudo du -sh /var/lib/sky /opt/sky
df -h /var/lib/sky
sudo systemctl start sky-backup
```

The archive lives in /var/lib/sky/sky.db. The writer uses APSW and WAL. The backup timer runs at 03:15 local time, checks the snapshot and retains three complete files in /var/lib/sky/backups. Copy verified snapshots to another disk for hardware failure protection. Recording pauses below 10 GiB free and resumes at 20 GiB. Backups require a further database-sized allocation above 20 GiB. There is no automatic track expiry. Retire old software releases separately from the archive.

To restore, stop sky-recorder, sky-api and sky-backup.timer. Wait for any running sky-backup job to finish. Move the existing database, WAL and SHM files together to a recovery directory. Install one verified snapshot as /var/lib/sky/sky.db with owner and group sky-archive and mode 0640. Restart the recorder, API and timer. Verify the health timestamp advances and historical searches return expected data. Retain the recovery directory until verified.

## API examples

The endpoints below take GET requests under /api/v1. Search pages return items and more. Pass the last id as before to fetch another page. Time ranges include start and exclude end.

- /health and /history/availability report the recording watermark and recent gaps.
- /aircraft?q=VT and /aircraft/8013fd/sessions search aircraft and contact sessions.
- /flights?q=IGO and /flights/1 expose recorded sessions and events.
- /flights/1/track returns up to 5000 points per page. Continue with after set to the last timestamp.
- /playback?start=1798555988&end=1798556200 accepts windows of up to 900 seconds. Continue with after and sid from the last record.
- /statistics/summary, /statistics/receiver and /statistics/traffic accept start and end. Summary counts sessions starting within the period. Receiver samples include up to 360 recent entries. Coverage uses all-time 0.05 degree cells at /statistics/coverage.

## Credits

Sky retains the tar1090 project license and credits. See LICENSE. Live observations come from stream1090 and readsb. The archive also contains observations from dump1090-fa. Registration and type data come from the installed tar1090-db. MapLibre renders OpenFreeMap with OpenStreetMap and OpenMapTiles attribution. Photos link to the photographer's original page. This display is for observation only.
