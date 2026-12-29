"""Render Sky's dedicated socket and LAN path from the original tar1090 files."""

import sys
from pathlib import Path

mode = sys.argv[1]
assert mode in {"preview", "live", "legacy", "local"}
if mode == "local":
    base = Path("/opt/sky/original-local.conf").read_text()
    anchor = '  "/tar1090/" => "/usr/local/share/tar1090/html/"'
    if base.count(anchor) != 1:
        raise SystemExit("Expected the stock /tar1090/ alias in 88-tar1090.conf")
    aliases = [
        '  "/tar1090/version.json" => "/usr/local/share/tar1090/html/version.json",',
        '  "/tar1090/db-" => "/usr/local/share/tar1090/html/db-",',
        '  "/tar1090/" => "/opt/sky/current/"',
    ]
    print(base.replace(anchor, "\n".join(aliases)))
    print(r"""
$HTTP["url"] =~ "^/tar1090/api/v1/" {
    proxy.server = ( "" => (( "host" => "127.0.0.1", "port" => 8755 )))
    proxy.header = ( "map-urlpath" => ( "/tar1090/api/v1/" => "/api/v1/" ) )
}
$HTTP["url"] =~ "^/tar1090/sky-assets/" {
    setenv.set-response-header = ("Cache-Control" => "public, max-age=31536000, immutable")
}
$HTTP["url"] =~ "^/tar1090/(api/|data/|(index[.]html|sky-config[.]json|sky-worker[.]js)?$)" {
    setenv.set-response-header = ("Cache-Control" => "no-store")
}
""")
    sys.exit()
base = Path("/opt/sky/original.conf").read_text()
anchor = '  "/" => "/usr/local/share/tar1090/html/"'
if base.count(anchor) != 1 or ":8504" not in base:
    raise SystemExit("Expected tar1090 port 8504 and default HTML path")
if mode == "legacy":
    print(base, end="")
    sys.exit()
aliases = ['  "/next/" => "/opt/sky/preview/",']
if mode == "live":
    aliases += [
        '  "/version.json" => "/usr/local/share/tar1090/html/version.json",',
        '  "/db-" => "/usr/local/share/tar1090/html/db-",',
        '  "/" => "/opt/sky/current/"',
    ]
else:
    aliases.append(anchor)
base = base.replace(anchor, "\n".join(aliases))
rules = r"""
$HTTP["url"] =~ "^/api/v1/" {
    proxy.server = ( "" => (( "host" => "127.0.0.1", "port" => 8755 )))
}
$HTTP["url"] =~ "^/(next/)?sky-assets/" {
    setenv.set-response-header = ("Cache-Control" => "public, max-age=31536000, immutable")
}
$HTTP["url"] =~ "^/(api/|data/|chunks/(current_|chunks[.]json)|(next/)?(index[.]html|sky-config[.]json|sky-worker[.]js)?$)" {
    setenv.set-response-header = ("Cache-Control" => "no-store")
}
"""
print(base.rstrip()[:-1] + rules + "}")
