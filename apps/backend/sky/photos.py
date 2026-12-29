"""Fetch attribution and thumbnail links for known aircraft. No image storage."""

import json
import time
import urllib.request
from functools import lru_cache
from threading import Lock

lock = Lock()
next_request = 0.0


@lru_cache(512)
def photo(code: str, hour: int):
    global next_request
    with lock:
        if time.monotonic() < next_request:
            raise BlockingIOError
        next_request = time.monotonic() + 1
    request = urllib.request.Request(
        "https://api.planespotters.net/pub/photos/hex/" + code,
        headers={"User-Agent": "Sky/1.0 (+https://github.com/advnpzn/tar1090)"},
    )
    try:
        with urllib.request.urlopen(request, timeout=4) as response:
            rows = json.loads(response.read(131072))["photos"]
        if rows:
            item = rows[0]
            return {
                "thumbnail": item.get("thumbnail_large", item.get("thumbnail")),
                "link": item["link"],
                "photographer": item["photographer"],
            }
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None
