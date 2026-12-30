#!/bin/bash
# Run as the Pi's administrator. Only installation and service changes use sudo.
set -euo pipefail
cd "$(dirname "$0")"
units=/etc/systemd/system
bin=/opt/sky/receiver
stream=cba1556dd39785ae8c09ef1c91a28144fb93e6f6
decoder=df64deffba488020c2fecce6d4d0d55ec36f9695

check_feeder() {
    sudo grep -qx 'receiver="beast-tcp"' /etc/fr24feed.ini
    sudo grep -qx 'host="127.0.0.1:30005"' /etc/fr24feed.ini
}

stage() {
    local build=$1
    check_feeder
    test "$(git -C "$build/readsb" rev-parse HEAD)" = "$decoder"
    test "$(git -C "$build/stream1090" rev-parse HEAD)" = "$stream"
    test -x "$build/readsb/readsb"
    test -x "$build/stream-build/stream1090"
    test -x /usr/bin/socat
    if ! getent passwd sky-radio >/dev/null; then
        sudo useradd --system --user-group --no-create-home --home-dir /nonexistent \
            --shell /usr/sbin/nologin sky-radio
    fi
    sudo install -d "$bin" /etc/sky "$units/fr24feed.service.d"
    sudo install -m 0755 "$build/readsb/readsb" "$build/stream-build/stream1090" "$bin/"
    if ! test -e /etc/sky/rtlsdr.ini; then
        sudo install -m 0644 rtlsdr.ini /etc/sky/
    fi
    sudo install -m 0644 stream1090.service readsb.service "$units/"
    sudo install -m 0644 fr24feed.conf "$units/fr24feed.service.d/sky-receiver.conf"
    sudo systemctl daemon-reload
    sudo systemd-analyze verify readsb.service stream1090.service fr24feed.service
}

rollback() {
    sudo systemctl disable --now stream1090.service readsb.service
    # Never remove the old decoder's real runtime directory.
    if [[ -L /run/dump1090-fa && $(readlink -f /run/dump1090-fa) == /run/readsb ]]; then
        sudo unlink /run/dump1090-fa
    fi
    sudo systemctl enable --now dump1090-fa.service
    sudo systemctl restart fr24feed.service
}

activate() {
    check_feeder
    sudo systemd-analyze verify readsb.service stream1090.service fr24feed.service
    sudo systemctl start sky-backup.service
    trap 'trap - ERR; echo "Receiver switch failed, restoring dump1090-fa" >&2; rollback; exit 1' ERR
    sudo systemctl stop dump1090-fa.service
    sudo systemctl start readsb.service stream1090.service
    sudo systemctl restart fr24feed.service
    sleep 5
    systemctl is-active --quiet readsb.service
    systemctl is-active --quiet stream1090.service
    systemctl is-active --quiet fr24feed.service
    test -s /run/dump1090-fa/aircraft.json
    test -s /run/readsb/receiver.json
    pgrep -u sky-radio -x stream1090 >/dev/null
    timeout 30 bash -c 'until fr24feed-status | grep -q "^Receiver: connected"; do sleep 1; done'
    sudo systemctl enable readsb.service stream1090.service fr24feed.service
    sudo systemctl disable dump1090-fa.service
    trap - ERR
}

case "${1:-}" in
    stage) stage "${2:?Pass the absolute path to the tested build directory}" ;;
    activate) activate ;;
    rollback) rollback ;;
    *) echo "Usage: $0 stage /absolute/build/path | activate | rollback" >&2; exit 2 ;;
esac
