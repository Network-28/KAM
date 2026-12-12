import importlib
import json

from fastapi.testclient import TestClient

_LOGIN = {"authMode": "builtin", "authUsername": "admin", "authPassword": "local-secret"}


def _start(tmp_path, monkeypatch, save=True):
    """Load KAM as a fresh process would, with state in tmp_path."""
    monkeypatch.setenv("KAM_ASSETS_ROOT", str(tmp_path / "assets"))
    (tmp_path / "assets").mkdir(exist_ok=True)
    monkeypatch.setenv("KAM_SETTINGS_PATH", str(tmp_path / "settings.json"))
    for name in ("KAM_AUTH_MODE", "KAM_AUTH_USERNAME", "KAM_AUTH_PASSWORD", "KAM_SESSIONS_PATH"):
        monkeypatch.delenv(name, raising=False)
    settings = importlib.reload(importlib.import_module("app.services.settings"))
    if save:
        settings.save_settings(_LOGIN)
    auth = importlib.reload(importlib.import_module("app.services.auth"))
    importlib.reload(importlib.import_module("app.routers.auth"))
    importlib.reload(importlib.import_module("app.routers.settings"))
    main = importlib.reload(importlib.import_module("app.main"))
    return TestClient(main.app), auth, settings


def _sign_in(client):
    response = client.post("/auth/login", json={"username": "admin", "password": "local-secret"})
    assert response.status_code == 200
    return client.cookies.get("kam_auth")


def test_sign_in_survives_a_restart(tmp_path, monkeypatch):
    client, _, _ = _start(tmp_path, monkeypatch)
    token = _sign_in(client)

    restarted, _, _ = _start(tmp_path, monkeypatch, save=False)
    restarted.cookies.set("kam_auth", token)

    assert restarted.get("/api/settings").status_code == 200


def test_saved_file_holds_no_usable_token(tmp_path, monkeypatch):
    client, auth, _ = _start(tmp_path, monkeypatch)
    token = _sign_in(client)

    text = (tmp_path / "sessions.json").read_text(encoding="utf-8")

    assert token not in text
    assert auth._session_key(token) in json.loads(text)["sessions"]


def test_sign_out_survives_a_restart(tmp_path, monkeypatch):
    client, _, _ = _start(tmp_path, monkeypatch)
    token = _sign_in(client)
    assert client.post("/auth/logout").status_code in (200, 204)

    restarted, _, _ = _start(tmp_path, monkeypatch, save=False)
    restarted.cookies.set("kam_auth", token)

    assert restarted.get("/api/settings").status_code == 401


def test_changing_the_password_still_signs_everyone_out(tmp_path, monkeypatch):
    client, auth, settings = _start(tmp_path, monkeypatch)
    token = _sign_in(client)
    settings.save_settings({**_LOGIN, "authPassword": "another-secret"})

    restarted, _, _ = _start(tmp_path, monkeypatch, save=False)
    restarted.cookies.set("kam_auth", token)

    assert restarted.get("/api/settings").status_code == 401


def test_expired_sign_in_is_refused_after_restart(tmp_path, monkeypatch):
    client, auth, _ = _start(tmp_path, monkeypatch)
    token = _sign_in(client)
    path = tmp_path / "sessions.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    for value in data["sessions"].values():
        value[0] = 1.0
    path.write_text(json.dumps(data), encoding="utf-8")

    restarted, _, _ = _start(tmp_path, monkeypatch, save=False)
    restarted.cookies.set("kam_auth", token)

    assert restarted.get("/api/settings").status_code == 401


def test_unreadable_file_is_ignored(tmp_path, monkeypatch):
    (tmp_path / "sessions.json").write_text("not json", encoding="utf-8")
    client, _, _ = _start(tmp_path, monkeypatch)

    _sign_in(client)

    assert client.get("/api/settings").status_code == 200
    assert "sessions" in json.loads((tmp_path / "sessions.json").read_text(encoding="utf-8"))
