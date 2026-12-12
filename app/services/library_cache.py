"""Short-lived cache of Plex library listings.

Listing a whole library from Plex is the slowest part of the library page,
and the Need Attention filter, the counts and bulk import used to repeat it
for every page of results. Results are kept for a short time
(``KAM_LIBRARY_CACHE_SECONDS``, 60 by default, 0 to turn off) and dropped
whenever the Plex settings change.
"""
from __future__ import annotations

import copy
import os
import threading
import time
from typing import Any, Callable, Dict, Hashable, Tuple

_TTL_ENV = "KAM_LIBRARY_CACHE_SECONDS"
_DEFAULT_TTL_SECONDS = 60.0
_MAX_ENTRIES = 64

_LOCK = threading.Lock()
_ENTRIES: Dict[Hashable, Tuple[float, Any]] = {}


def ttl_seconds() -> float:
    raw = os.getenv(_TTL_ENV)
    if raw is None or not raw.strip():
        return _DEFAULT_TTL_SECONDS
    try:
        return max(0.0, float(raw))
    except ValueError:
        return _DEFAULT_TTL_SECONDS


def get_or_load(key: Hashable, loader: Callable[[], Any]) -> Any:
    """Return a copy of the cached value for *key*, loading it if needed.

    Errors from *loader* are not cached. Callers get their own copy, so
    changing the result can't change what later requests see.
    """
    ttl = ttl_seconds()
    if ttl <= 0:
        return loader()
    now = time.monotonic()
    with _LOCK:
        entry = _ENTRIES.get(key)
        if entry and now - entry[0] < ttl:
            return copy.deepcopy(entry[1])
    value = loader()
    with _LOCK:
        if len(_ENTRIES) >= _MAX_ENTRIES:
            oldest = min(_ENTRIES, key=lambda k: _ENTRIES[k][0])
            _ENTRIES.pop(oldest, None)
        _ENTRIES[key] = (time.monotonic(), copy.deepcopy(value))
    return value


def clear_cache() -> None:
    with _LOCK:
        _ENTRIES.clear()
