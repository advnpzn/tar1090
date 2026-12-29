#!/bin/bash
# Run from the checkout as the developer, after building the static app.
set -euo pipefail
cd "$(dirname "$0")/.."
site=/etc/lighttpd/conf-available/95-tar1090-otherport.conf
lan=/etc/lighttpd/conf-available/88-tar1090.conf
root=/opt/sky
mode=${1:-preview}
prior=$(readlink "$root/current" || true)
link_release(){
    sudo ln -s "$1" "$root/$2.new"
    sudo mv -Tf "$root/$2.new" "$root/$2"
}
case "$mode" in
    preview)
        test -f apps/sky/dist/index.html
        release=$root/releases/$(date +%s)
        sudo install -d "$release"
        sudo cp -r apps/sky/dist/. "$release/"
        # Keep lazy imports working across a release switch for existing tabs.
        if test -d "$root/current/sky-assets"; then
            sudo cp -an "$root/current/sky-assets/." "$release/sky-assets/"
        fi
        link_release "$release" preview
        if ! test -e "$root/original.conf"; then
            sudo cp "$site" "$root/original.conf"
        fi
        if ! test -e /etc/lighttpd/conf-enabled/10-proxy.conf; then
            sudo lighty-enable-mod proxy
        fi
        if grep -q "$root/current" "$site"; then exit 0; fi
        ;;
    live)
        test -s "$root/preview/index.html"
        curl -fsS http://127.0.0.1:8504/next/ | grep -q sky-assets
        curl -fsS http://127.0.0.1:8504/api/v1/health | grep -q recording
        if test -e "$lan" && ! test -e "$root/original-local.conf"; then
            sudo cp "$lan" "$root/original-local.conf"
        fi
        ;;
    rollback)
        test -s "$root/previous/index.html"
        ;;
    legacy) ;;
    *) echo 'Expected preview, live, rollback or legacy'; exit 1 ;;
esac
candidate=$(mktemp)
local_candidate=$(mktemp)
trap 'unlink "$candidate"; unlink "$local_candidate"' EXIT
if [[ "$mode" == rollback ]]; then
    cp "$root/pre-change.conf" "$candidate"
    if test -s "$root/pre-local.conf"; then
        cp "$root/pre-local.conf" "$local_candidate"
    fi
else
    python3 deploy/site.py "$mode" > "$candidate"
    if [[ "$mode" == live && -f "$lan" ]]; then
        python3 deploy/site.py local > "$local_candidate"
    elif [[ "$mode" == legacy && -f "$root/original-local.conf" ]]; then
        cp "$root/original-local.conf" "$local_candidate"
    fi
fi
sudo cp "$site" "$root/pre-change.conf"
if test -s "$local_candidate"; then sudo cp "$lan" "$root/pre-local.conf"; fi
restore() {
    sudo cp "$root/pre-change.conf" "$site"
    if test -s "$local_candidate"; then sudo cp "$root/pre-local.conf" "$lan"; fi
    if test -n "$prior"; then link_release "$prior" current; fi
    sudo systemctl reload lighttpd
    exit 1
}
trap restore ERR
if [[ "$mode" == live ]]; then
    if test -n "$prior"; then link_release "$prior" previous; fi
    link_release "$(readlink "$root/preview")" current
elif [[ "$mode" == rollback ]]; then
    link_release "$(readlink "$root/previous")" current
fi
sudo install -m 0644 "$candidate" "$site"
if test -s "$local_candidate"; then
    sudo install -m 0644 "$local_candidate" "$lan"
fi
sudo lighttpd -tt -f /etc/lighttpd/lighttpd.conf
sudo systemctl reload lighttpd
if [[ "$mode" == live && -s "$local_candidate" ]]; then
    curl --retry 4 --retry-all-errors --retry-delay 1 -fsS http://127.0.0.1/tar1090/api/v1/health | grep -q recording
    curl -fsS http://127.0.0.1/tar1090/ | cmp - "$root/current/index.html"
fi
