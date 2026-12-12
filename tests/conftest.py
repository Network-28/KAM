import importlib

import pytest


@pytest.fixture(autouse=True)
def _fresh_library_cache():
    # Each test fakes its own Plex library, so nothing may carry over.
    # Imported here: pytest loads this file before the repo root is importable.
    library_cache = importlib.import_module("app.services.library_cache")
    library_cache.clear_cache()
    yield
    library_cache.clear_cache()
