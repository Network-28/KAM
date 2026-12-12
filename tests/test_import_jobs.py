import pytest
from fastapi import HTTPException

from app.routers import import_jobs
from test_items_route import items_env  # noqa: F401  (fixture)


@pytest.fixture(autouse=True)
def _fresh_job():
    import_jobs.reset()
    yield
    import_jobs.reset()


def _ok(path="/x", replaced=False):
    return {"ok": True, "path": path, "src": "plex", "error": None, "replaced": replaced}


def _run(monkeypatch, items, library="Movies", options=None, **request):
    monkeypatch.setattr(import_jobs, "_all_items", lambda _request: list(items))
    req = import_jobs.ImportJobRequest(library=library, options=options or {}, **request)
    return import_jobs.start_job(req, background=False)


def test_imports_ready_items_and_reports_skipped_ones(monkeypatch):
    calls = []

    def fake_movie(**kwargs):
        calls.append(kwargs)
        return {"ok": True, "results": {"poster": _ok(replaced=True), "background": _ok()}}

    monkeypatch.setattr(import_jobs.imports_router, "import_movie_both", fake_movie)
    job = _run(
        monkeypatch,
        [
            {"ratingKey": "1", "title": "Ready", "folderName": "Ready (2020)", "assetReady": True, "type": "movie"},
            {"ratingKey": "2", "title": "Missing", "assetReady": False, "type": "movie"},
        ],
        options={"poster": True, "background": False},
    )

    assert job["status"] == "done"
    assert job["total"] == 1 and job["processed"] == 1
    assert calls == [
        {
            "library": "Movies",
            "folderName": "Ready (2020)",
            "ratingKey": "1",
            "posterUrl": None,
            "backgroundUrl": None,
            "includePoster": True,
            "includeBackground": False,
        }
    ]
    assert job["receipt"] == {"imported": 1, "overwritten": 1, "skipped": 1, "failed": 1}
    assert [(f["title"], f["asset"]) for f in job["failures"]] == [("Missing", "Item")]


def test_shows_use_the_show_import_with_tv_options(monkeypatch):
    calls = []

    def fake_show(**kwargs):
        calls.append(kwargs)
        return {
            "ok": True,
            "poster": _ok(),
            "background": _ok(),
            "seasons": [_ok(), {"index": 2, "ok": False, "error": "no art"}],
            "seasonBackgrounds": [],
        }

    monkeypatch.setattr(import_jobs.imports_router, "import_show_all", fake_show)
    job = _run(
        monkeypatch,
        [{"ratingKey": "5", "title": "Show", "folderName": "Show", "assetReady": True, "type": "show"}],
        library="TV Shows",
        options={"seriesPoster": True, "seriesBackground": False, "seasonPosters": True, "seasonBackgrounds": False},
    )

    assert calls[0]["includePoster"] is True
    assert calls[0]["includeBackground"] is False
    assert calls[0]["includeSeasons"] is True
    assert calls[0]["includeSeasonBackgrounds"] is False
    assert [(f["asset"], f["message"], f["isShow"]) for f in job["failures"]] == [("Season 02", "no art", True)]
    assert job["receipt"]["imported"] == 2


def test_one_failing_item_does_not_stop_the_job(monkeypatch):
    def fake_movie(**kwargs):
        if kwargs["ratingKey"] == "1":
            raise HTTPException(status_code=422, detail="Asset folder not found")
        return {"ok": True, "results": {"poster": _ok(), "background": _ok()}}

    monkeypatch.setattr(import_jobs.imports_router, "import_movie_both", fake_movie)
    job = _run(
        monkeypatch,
        [
            {"ratingKey": "1", "title": "Bad", "folderName": "Bad", "assetReady": True},
            {"ratingKey": "2", "title": "Good", "folderName": "Good", "assetReady": True},
        ],
    )

    assert job["status"] == "done" and job["processed"] == 2
    assert {(f["title"], f["asset"], f["message"]) for f in job["failures"]} == {
        ("Bad", "Poster", "Asset folder not found"),
        ("Bad", "Background", "Asset folder not found"),
    }
    assert job["receipt"]["imported"] == 2


def test_collections_use_the_collection_import(monkeypatch):
    calls = []
    monkeypatch.setattr(
        import_jobs.imports_router,
        "import_collection_both",
        lambda **kw: calls.append(kw) or {"ok": True, "results": {"poster": _ok(), "background": _ok()}},
    )
    job = _run(monkeypatch, [{"ratingKey": "9", "title": "Saga", "folderName": "Saga", "assetReady": True}], library="Collections")

    assert job["status"] == "done"
    assert calls[0]["folderName"] == "Saga"


def test_listing_failure_marks_the_job_failed(monkeypatch):
    def boom(_request):
        raise HTTPException(status_code=500, detail="PLEX_URL or PLEX_TOKEN not set")

    monkeypatch.setattr(import_jobs, "_all_items", boom)
    job = import_jobs.start_job(import_jobs.ImportJobRequest(library="Movies"), background=False)

    assert job["status"] == "failed"
    assert job["error"] == "PLEX_URL or PLEX_TOKEN not set"
    assert job["failures"][0]["message"] == "Import failed: PLEX_URL or PLEX_TOKEN not set"


def test_cancel_stops_before_the_next_item(monkeypatch):
    calls = []

    def fake_movie(**kwargs):
        calls.append(kwargs["ratingKey"])
        import_jobs._CANCEL.set()
        return {"ok": True, "results": {"poster": _ok(), "background": _ok()}}

    monkeypatch.setattr(import_jobs.imports_router, "import_movie_both", fake_movie)
    job = _run(
        monkeypatch,
        [{"ratingKey": str(n), "title": str(n), "folderName": str(n), "assetReady": True} for n in range(3)],
    )

    assert calls == ["0"]
    assert job["status"] == "cancelled"


def test_only_one_job_runs_at_a_time(monkeypatch):
    import_jobs._CURRENT = {"status": "running"}

    with pytest.raises(HTTPException) as exc:
        import_jobs.start_job(import_jobs.ImportJobRequest(library="Movies"), background=False)

    assert exc.value.status_code == 409


def test_job_runs_in_the_background_and_reports_progress(monkeypatch):
    monkeypatch.setattr(import_jobs, "_all_items", lambda _r: [{"ratingKey": "1", "title": "A", "folderName": "A", "assetReady": True}])
    monkeypatch.setattr(
        import_jobs.imports_router,
        "import_movie_both",
        lambda **kw: {"ok": True, "results": {"poster": _ok(), "background": _ok()}},
    )

    started = import_jobs.create_import_job(import_jobs.ImportJobRequest(library="Movies"))
    import_jobs._THREAD.join(timeout=5)
    job = import_jobs.get_current_import_job()["job"]

    assert started["status"] == "running"
    assert job["id"] == started["id"]
    assert job["status"] == "done" and job["receipt"]["imported"] == 2


def test_gathers_every_item_of_a_real_library_listing(items_env, monkeypatch):
    calls = []
    monkeypatch.setattr(
        import_jobs.imports_router,
        "import_movie_both",
        lambda **kw: calls.append(kw["ratingKey"]) or {"ok": True, "results": {"poster": _ok(), "background": _ok()}},
    )
    monkeypatch.setattr(import_jobs, "items_router", items_env.items_router)

    job = import_jobs.start_job(import_jobs.ImportJobRequest(library="Movies"), background=False)

    assert sorted(calls) == ["11", "33"]
    assert [f["ratingKey"] for f in job["failures"]] == ["22"]  # no asset folder yet
