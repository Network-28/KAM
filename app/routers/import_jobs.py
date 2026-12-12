# app/routers/import_jobs.py
"""Whole-library "Import Assets" runs as a job on the server.

The job keeps going when the browser tab is closed or the computer sleeps,
and any page can pick up its progress. One job runs at a time; the image
runs a single worker, so the job lives in memory.
"""
from __future__ import annotations

import copy
import logging
import threading
import time
import uuid
from typing import Any, Callable, Dict, List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from . import collections as collections_router
from . import imports as imports_router
from . import items as items_router

logger = logging.getLogger(__name__)

router = APIRouter()

_LOCK = threading.Lock()
_CURRENT: Optional[Dict[str, Any]] = None
_CANCEL = threading.Event()
_THREAD: Optional[threading.Thread] = None
_COLLECTIONS_PAGE_SIZE = 200


class ImportJobRequest(BaseModel):
    library: str = Field(..., min_length=1)
    query: Optional[str] = None
    notReadyOnly: bool = False
    collectionsOnly: bool = False
    options: Dict[str, bool] = Field(default_factory=dict)


# ---------- options and item kinds (mirror the UI's rules) ----------


def is_collections(library: str, collections_only: bool) -> bool:
    return collections_only or library.strip().lower() == "collections"


def is_show_item(item: Dict[str, Any], library: str) -> bool:
    lib = (library or "").lower()
    kind = str(item.get("type") or "").lower()
    return "tv" in lib or kind == "show" or item.get("isShow") is True


def _option(options: Dict[str, Any], *keys: str) -> bool:
    for key in keys:
        if key in options and options[key] is not None:
            return bool(options[key])
    return True


def primary_options(options: Dict[str, Any]) -> Dict[str, bool]:
    return {
        "includePoster": _option(options, "poster", "includePoster", "seriesPoster"),
        "includeBackground": _option(options, "background", "includeBackground", "seriesBackground"),
    }


def show_options(options: Dict[str, Any]) -> Dict[str, bool]:
    return {
        "includePoster": _option(options, "seriesPoster", "poster", "includePoster"),
        "includeBackground": _option(options, "seriesBackground", "background", "includeBackground"),
        "includeSeasons": _option(options, "seasonPosters", "seasons", "includeSeasons"),
        "includeSeasonBackgrounds": _option(options, "seasonBackgrounds", "includeSeasonBackgrounds"),
    }


# ---------- results, failures and the receipt (same shapes as the UI) ----------


def _asset(part: Any, fallback_error: Optional[str] = None) -> Dict[str, Any]:
    part = part if isinstance(part, dict) else {}
    return {
        "ok": bool(part.get("ok")),
        "path": part.get("path") or None,
        "src": part.get("src") or None,
        "error": part.get("error") or fallback_error or None,
        "replaced": bool(part.get("replaced")),
    }


def _season(part: Any) -> Dict[str, Any]:
    entry = _asset(part)
    entry["index"] = part.get("index") if isinstance(part, dict) else None
    return entry


def _result(endpoint: str, raw: Dict[str, Any], wanted: Dict[str, bool], error: Optional[str] = None) -> Dict[str, Any]:
    parts = raw.get("results", raw) if isinstance(raw, dict) else {}
    poster = _asset(parts.get("poster"), error) if wanted.get("includePoster") else None
    background = _asset(parts.get("background"), error) if wanted.get("includeBackground") else None
    seasons = [_season(s) for s in parts.get("seasons") or []] if wanted.get("includeSeasons") else []
    season_backgrounds = (
        [_season(s) for s in parts.get("seasonBackgrounds") or []]
        if wanted.get("includeSeasonBackgrounds")
        else []
    )
    ok = bool(raw.get("ok")) if isinstance(raw, dict) and "ok" in raw else False
    return {
        "ok": ok and not error,
        "poster": poster,
        "background": background,
        "seasons": seasons,
        "seasonBackgrounds": season_backgrounds,
        "error": error,
        "endpoint": endpoint,
    }


def _failure(context: Dict[str, Any], asset: str, message: Optional[str]) -> Dict[str, Any]:
    return {**context, "asset": asset, "message": message or "Unknown error"}


def _season_label(index: Any, suffix: str = "") -> str:
    if index is None:
        return f"Season{suffix}"
    try:
        return f"Season {int(str(index)):02d}{suffix}"
    except ValueError:
        return f"Season {index}{suffix}"


def result_failures(context: Dict[str, Any], result: Dict[str, Any]) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    if result.get("poster") and not result["poster"]["ok"]:
        out.append(_failure(context, "Poster", result["poster"]["error"] or "Failed to import poster"))
    if result.get("background") and not result["background"]["ok"]:
        out.append(_failure(context, "Background", result["background"]["error"] or "Failed to import background"))
    for season in result.get("seasons") or []:
        if not season["ok"]:
            out.append(
                _failure(context, _season_label(season.get("index")), season["error"] or "Failed to import season poster")
            )
    for season in result.get("seasonBackgrounds") or []:
        if not season["ok"]:
            out.append(
                _failure(
                    context,
                    _season_label(season.get("index"), " Background") if season.get("index") is not None else "Season Background",
                    season["error"] or "Failed to import season background",
                )
            )
    if not out and not result.get("ok") and result.get("error"):
        out.append(_failure(context, "Import", result["error"]))
    return out


def add_to_receipt(receipt: Dict[str, int], result: Dict[str, Any]) -> None:
    entries = [
        e
        for e in [result.get("poster"), result.get("background"), *(result.get("seasons") or []), *(result.get("seasonBackgrounds") or [])]
        if isinstance(e, dict)
    ]
    if not entries and not result.get("ok"):
        receipt["failed"] += 1
        return
    for entry in entries:
        if entry["ok"]:
            receipt["imported"] += 1
            if entry["replaced"]:
                receipt["overwritten"] += 1
        else:
            receipt["failed"] += 1


# ---------- gathering items and importing one ----------


def _all_items(request: ImportJobRequest) -> List[Dict[str, Any]]:
    library = request.library.strip()
    if is_collections(library, request.collectionsOnly):
        selected = None if library.lower() == "collections" else library
        found: List[Dict[str, Any]] = []
        page = 1
        while True:
            data = collections_router.collections(
                library=selected,
                query=request.query or None,
                page=page,
                page_size=_COLLECTIONS_PAGE_SIZE,
                not_ready_only=request.notReadyOnly,
            )
            found.extend(data.get("items") or [])
            if page >= int(data.get("total_pages") or 1):
                return found
            page += 1
    data = items_router.list_items(
        library=library,
        page=1,
        page_size=10**9,
        query=request.query or None,
        sort="title",
        not_ready_only=request.notReadyOnly,
        include_counts=True,
        counts_only=False,
    )
    return list(data.get("items") or [])


def _call(endpoint: str, wanted: Dict[str, bool], fn: Callable[[], Dict[str, Any]]) -> Dict[str, Any]:
    try:
        return _result(endpoint, fn(), wanted)
    except HTTPException as exc:
        return _result(endpoint, {}, wanted, error=str(exc.detail))
    except Exception as exc:  # one item must not stop the job
        logger.warning("Bulk import of one item failed: %s", exc)
        return _result(endpoint, {}, wanted, error=str(exc))


def import_one(library: str, item: Dict[str, Any], options: Dict[str, Any], collections: bool) -> Dict[str, Any]:
    rating_key = str(item.get("ratingKey") or "")
    folder = item.get("folderName") or item.get("folder") or item.get("name") or item.get("title") or ""
    if collections:
        wanted = primary_options(options)
        if not any(wanted.values()):
            return _result("collection", {"ok": True}, wanted)
        return _call(
            "collection",
            wanted,
            lambda: imports_router.import_collection_both(
                library=library, folderName=folder, ratingKey=rating_key, **wanted
            ),
        )
    if is_show_item(item, library):
        wanted = show_options(options)
        if not any(wanted.values()):
            return _result("show", {"ok": True}, wanted)
        return _call(
            "show",
            wanted,
            lambda: imports_router.import_show_all(
                library=library, folderName=folder, ratingKey=rating_key, **wanted
            ),
        )
    wanted = primary_options(options)
    if not any(wanted.values()):
        return _result("movie", {"ok": True}, wanted)
    return _call(
        "movie",
        wanted,
        lambda: imports_router.import_movie_both(
            library=library,
            folderName=folder,
            ratingKey=rating_key,
            posterUrl=None,
            backgroundUrl=None,
            **wanted,
        ),
    )


def _context(library: str, item: Dict[str, Any], collections: bool) -> Dict[str, Any]:
    return {
        "library": library,
        "title": item.get("title") or item.get("name") or "(Untitled)",
        "folder": item.get("folderName") or item.get("folder") or item.get("name") or item.get("title") or "",
        "ratingKey": item.get("ratingKey"),
        "type": item.get("type") or "",
        "year": item.get("year"),
        "isShow": (not collections) and is_show_item(item, library),
    }


# ---------- the job ----------


def _update(**changes: Any) -> None:
    with _LOCK:
        if _CURRENT is not None:
            _CURRENT.update(changes)


def _run(job_id: str, request: ImportJobRequest) -> None:
    library = request.library.strip()
    collections = is_collections(library, request.collectionsOnly)
    failures: List[Dict[str, Any]] = []
    receipt = {"imported": 0, "overwritten": 0, "skipped": 0, "failed": 0}
    try:
        everything = _all_items(request)
        importable = [it for it in everything if it.get("assetReady") is not False]
        skipped = [it for it in everything if it.get("assetReady") is False]
        receipt["skipped"] = len(skipped)
        for item in skipped:
            failures.append(_failure(_context(library, item, collections), "Item", "Skipped (asset folder missing)"))
        _update(phase="importing", total=len(importable), skipped=len(skipped),
                failures=copy.deepcopy(failures), receipt=dict(receipt))

        for done, item in enumerate(importable, start=1):
            if _CANCEL.is_set():
                break
            result = import_one(library, item, request.options, collections)
            add_to_receipt(receipt, result)
            failures.extend(result_failures(_context(library, item, collections), result))
            _update(processed=done, failures=copy.deepcopy(failures), receipt=dict(receipt))

        receipt["failed"] = max(receipt["failed"], len(failures))
        status = "cancelled" if _CANCEL.is_set() else "done"
        _update(status=status, phase=status, failures=copy.deepcopy(failures),
                receipt=dict(receipt), finishedAt=time.time())
    except Exception as exc:
        message = str(exc.detail) if isinstance(exc, HTTPException) else str(exc)
        logger.warning("Bulk import for %s stopped: %s", library, message)
        failures.append(_failure({"library": library, "title": "", "folder": ""}, "Import", f"Import failed: {message}"))
        receipt["failed"] = max(receipt["failed"], len(failures))
        _update(status="failed", phase="failed", error=message, failures=copy.deepcopy(failures),
                receipt=dict(receipt), finishedAt=time.time())


def start_job(request: ImportJobRequest, *, background: bool = True) -> Dict[str, Any]:
    global _CURRENT, _THREAD
    with _LOCK:
        if _CURRENT is not None and _CURRENT["status"] == "running":
            raise HTTPException(status_code=409, detail="An import is already running.")
        _CANCEL.clear()
        _CURRENT = {
            "id": uuid.uuid4().hex,
            "library": request.library.strip(),
            "collectionsOnly": request.collectionsOnly,
            "status": "running",
            "phase": "preparing",
            "total": 0,
            "processed": 0,
            "skipped": 0,
            "failures": [],
            "receipt": {"imported": 0, "overwritten": 0, "skipped": 0, "failed": 0},
            "error": None,
            "startedAt": time.time(),
            "finishedAt": None,
        }
        job_id = _CURRENT["id"]
        snapshot = copy.deepcopy(_CURRENT)
    if background:
        _THREAD = threading.Thread(target=_run, args=(job_id, request), name="kam-import", daemon=True)
        _THREAD.start()
    else:
        _run(job_id, request)
        snapshot = current_job() or snapshot
    return snapshot


def current_job() -> Optional[Dict[str, Any]]:
    with _LOCK:
        return copy.deepcopy(_CURRENT) if _CURRENT is not None else None


def reset() -> None:
    """Forget the last job (tests only)."""
    global _CURRENT
    with _LOCK:
        _CURRENT = None
    _CANCEL.clear()


@router.post("/api/import/jobs")
def create_import_job(request: ImportJobRequest) -> Dict[str, Any]:
    return start_job(request)


@router.get("/api/import/jobs/current")
def get_current_import_job() -> Dict[str, Any]:
    return {"job": current_job()}


@router.post("/api/import/jobs/current/cancel")
def cancel_current_import_job() -> Dict[str, Any]:
    with _LOCK:
        running = _CURRENT is not None and _CURRENT["status"] == "running"
    if running:
        _CANCEL.set()
    return {"job": current_job(), "cancelling": running}
