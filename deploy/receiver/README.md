# Sky receiver on the Pi 5

The Pi runs three services at boot. readsb creates a private input socket and publishes aircraft data. stream1090 opens the RTL-SDR Blog V4 and sends messages to that socket through socat. The packaged fr24feed service starts after both and connects to readsb on the existing Beast TCP port. A systemd drop-in sets the order without replacing the feeder's unit or changing its station registration.

## Check the receiver

```sh
systemctl is-enabled readsb stream1090 fr24feed tar1090 sky-recorder sky-api sky-backup.timer lighttpd
systemctl is-active readsb stream1090 fr24feed tar1090 sky-recorder sky-api sky-backup.timer lighttpd
fr24feed-status
sudo ss -tnp '( sport = :30005 or dport = :30005 )'
journalctl -u readsb -u stream1090 -n 30 --no-pager
curl -fsS http://127.0.0.1:8504/api/v1/health
jq '{now, messages, aircraft: (.aircraft | length)}' /run/readsb/aircraft.json
jq '.last1min | {messages, positions: .position_count_total}' /run/readsb/stats.json
```

Check both the receiver connection and the FR24 link. The connection carries heartbeats during quiet periods. Confirm reception separately using the message count and tracked aircraft. The stats file can take several seconds to appear. Never feed recordings into the live decoder.

Radio settings live in `/etc/sky/rtlsdr.ini`. The supplied configuration uses 49.6 dB tuner gain, digital AGC off and bias tee off. The service selects 2.4 MS/s input, 12 MHz upsampling and the built-in FIR filter. After editing the INI run `sudo systemctl restart stream1090`. That briefly interrupts reception.

## Build and install

These steps assume the Debian 13 ARM64 Pi 5, Sky backend with its backup service, the existing dump1090-fa installation and an already registered fr24feed with `receiver="beast-tcp"` and `host="127.0.0.1:30005"`. Keep the sharing key out of this repository. Run from the checkout root.

```sh
sudo apt-get install --no-install-recommends build-essential git cmake pkg-config librtlsdr-dev libusb-1.0-0-dev libzstd-dev zlib1g-dev libncurses-dev socat
build=$(mktemp -d)
git clone https://github.com/mgrone/stream1090.git "$build/stream1090"
git -C "$build/stream1090" checkout --detach cba1556dd39785ae8c09ef1c91a28144fb93e6f6
git clone https://github.com/wiedehopf/readsb.git "$build/readsb"
git -C "$build/readsb" checkout --detach df64deffba488020c2fecce6d4d0d55ec36f9695
cmake -S "$build/stream1090" -B "$build/stream-build" \
  -DENABLE_RTLSDR_BLOG=OFF -DENABLE_RTLSDR_RECORDER=OFF -DENABLE_STATS=OFF \
  -DENABLE_RSSI=ON -DBUILD_TESTING=ON -DSTREAM1090_ARCH_FLAGS=-mcpu=cortex-a76
cmake --build "$build/stream-build" --parallel 2
ctest --test-dir "$build/stream-build" --output-on-failure
make -C "$build/readsb" -j2 readsb
make -C "$build/readsb" test
deploy/receiver/receiver.sh stage "$build"
```

Staging installs the binaries under `/opt/sky/receiver`, creates the unprivileged sky-radio account, and installs systemd units. Staging preserves an existing tuner configuration. Only the stream1090 unit receives supplementary plugdev access. The original TCP ports 30002, 30003, 30004, 30005 and 30104 remain available. The raw input from stream1090 uses `/run/sky-radio/input/avr.sock`.

After the tests pass, run `deploy/receiver/receiver.sh activate` for the initial switch. This saves a SQLite backup, stops dump1090-fa, starts the receiver, restarts fr24feed and checks its local connection. It enables automatic startup and disables dump1090-fa. Run the checks above after activation. For a later binary update, stage the build and run `sudo systemctl restart readsb stream1090 fr24feed`.

## Rollback

Run `deploy/receiver/receiver.sh rollback` to disable both new services, re-enable dump1090-fa and reconnect fr24feed. The original receiver configuration, archive and web deployment stay in place. The fr24feed ordering drop-in has no effect when the new units are disabled. Check `/run/dump1090-fa/receiver.json`, `fr24feed-status` and the Sky health endpoint after rollback.
