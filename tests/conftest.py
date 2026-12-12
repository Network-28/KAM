import pytest

from app.services import library_cache


@pytest.fixture(autouse=True)
def _fresh_library_cache():
    # Each test fakes its own Plex library, so nothing may carry over.
    library_cache.clear_cache()
    yield
    library_cache.clear_cache()
