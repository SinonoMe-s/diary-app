"""実データや本番のキーに触れず、旧DBと手帳APIを検証する。"""

import json
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
directory = TemporaryDirectory()
os.environ.update(DATABASE_URL=f"sqlite:///{directory.name}/test.db", GEMINI_API_KEY="", WEATHER_API_KEY="")

from app.config import get_settings
from app.database import Base, engine, initialize_database
from app.main import app
from app.services import weather_service

client = TestClient(app)
DAY = "2024-02-29"
PAGE = f"/notebook/pages/{DAY}"


@pytest.fixture(autouse=True)
def empty_tables() -> None:
    """各テストを空のデータから始める。"""
    Base.metadata.drop_all(engine)
    initialize_database(engine)
    token = client.post(
        "/auth/register", json={"username": "test-user", "password": "sample-login-123"}
    ).json()["token"]
    client.headers["Authorization"] = "Bearer " + token
    get_settings().gemini_api_key = get_settings().weather_api_key = None


def test_migrate_without_rewriting_legacy_values(tmp_path: Path) -> None:
    old = create_engine(f"sqlite:///{tmp_path}/legacy.db")
    with old.begin() as conn:
        conn.execute(
            text("CREATE TABLE diary_entries (id INTEGER PRIMARY KEY, mood_score INTEGER, diary_text TEXT)")
        )
        conn.execute(text("INSERT INTO diary_entries VALUES (1,-2,'以前の記録')"))
    initialize_database(old)
    initialize_database(old)
    assert {"self_mood", "pressure_source", "pressure_site", "pressure_time"} <= {
        column["name"] for column in inspect(old).get_columns("diary_entries")
    }
    with old.connect() as conn:
        row = conn.execute(text("SELECT mood_score,diary_text,self_mood FROM diary_entries")).one()
        assert tuple(row) == (-2, "以前の記録", None)


def test_morning_correction_conflict_and_null() -> None:
    start = {"sleep_minutes": 0, "expected_updated_at": None}
    first = client.put(PAGE, json=start).json()
    assert first["diary_text"] == "" and first["self_mood"] is None and first["sleep_hours"] == 0
    assert client.put(PAGE, json=start).status_code == 409
    after = {
        "diary_text": "夜、ほっとした。",
        "sleep_minutes": 431,
        "self_mood": 1,
        "expected_updated_at": first["updated_at"],
    }
    second = client.put(PAGE, json=after).json()
    assert round(second["sleep_hours"] * 60) == 431
    assert second["id"] == first["id"] and second["diary_text"] == after["diary_text"]
    assert client.put(PAGE, json=after).status_code == 409
    after.update(expected_updated_at=second["updated_at"], sleep_minutes=None, self_mood=10)
    last = client.put(PAGE, json=after).json()
    assert last["sleep_hours"] is None and last["self_mood"] == 10
    assert len(client.get("/entries").json()) == 1


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"sleep_minutes": 1441},
        {"sleep_minutes": -1},
        {"self_mood": 0},
        {"self_mood": 11},
        {"self_mood": 2.5},
        {"self_mood": True},
        {"weather": " "},
        {"pressure_hpa": 1200},
        {"pressure_hpa": 1001, "pressure_time": "24:00"},
    ],
)
def test_bad_input(payload: dict) -> None:
    assert client.put(PAGE, json={"expected_updated_at": None, **payload}).status_code == 422


def test_legacy_preserved_and_stale_summary_invalidated() -> None:
    old = client.post(
        "/entries",
        json={
            "entry_date": DAY,
            "diary_text": "午前はつらかった。",
            "mood_score": -2,
            "mood_label": "本人の記録",
            "ai_summary": "午前のまとめ",
            "keywords": ["疲れ"],
            "defer_analysis": True,
        },
    ).json()
    assert old["self_mood"] is None
    with engine.begin() as conn:
        conn.execute(text("UPDATE diary_entries SET keywords = 'invalid json'"))
    assert client.get("/entries").json()[0]["keywords"] == []
    reply = client.put(
        PAGE,
        json={
            "diary_text": old["diary_text"] + "午後は達成感もあった。",
            "self_mood": 7,
            "expected_updated_at": old["updated_at"],
            "pressure_hpa": 1013,
            "pressure_time": "09:30",
            "pressure_source": "manual",
            "location_name": "京都",
        },
    ).json()
    assert reply["self_mood"] == 7 and reply["mood_score"] == -2
    assert reply["ai_summary"] is None and reply["pressure_site"] == "京都"
    assert reply["pressure_time"] == "09:30"


def test_cited_mentor_private_selection_and_fabrication() -> None:
    one = client.put(
        PAGE,
        json={
            "expected_updated_at": None,
            "diary_text": "夜に散歩した。",
            "self_mood": 8,
            "location_name": "秘密の地名",
            "pressure_hpa": 978,
        },
    ).json()
    client.put(
        "/notebook/pages/2024-03-01", json={"expected_updated_at": None, "diary_text": "送らない日"}
    ).raise_for_status()
    request = {
        "question": "何をした？",
        "metric": "sleep",
        "sources": [{"id": one["id"], "updated_at": one["updated_at"]}],
    }
    assert client.post("/notebook/mentor", json=request).status_code == 503
    get_settings().gemini_api_key = "test"
    valid = {"day": DAY, "quote": "夜に散歩した。", "note": "夜は外を歩いていたようです。"}
    result = {"points": [dict(valid, day="2024-03-01"), dict(valid, quote="本を読んだ。"), valid]}
    fake = Mock(status_code=200)
    fake.json.return_value = {"candidates": [{"content": {"parts": [{"text": json.dumps(result)}]}}]}
    with patch("app.services.mentor.httpx.post", return_value=fake) as send:
        assert client.post("/notebook/mentor", json=request).json() == {"points": [valid]}
        data = str(send.call_args.kwargs["json"])
        assert "夜に散歩した。" in data and "送らない日" not in data
        assert "秘密の地名" not in data and "978" not in data
        client.put(PAGE, json={"diary_text": "変更", "expected_updated_at": one["updated_at"]})
        assert client.post("/notebook/mentor", json=request).status_code == 409
        assert send.call_count == 1


def test_weather_timestamp_is_observation_time() -> None:
    assert client.get("/notebook/services").json() == {"weather": False, "gemini": False}
    get_settings().weather_api_key = "test"
    fake = Mock()
    fake.json.return_value = {
        "weather": [{"description": "晴れ"}],
        "main": {"pressure": 1014},
        "dt": 1704067200,
    }
    with patch.object(weather_service.httpx, "get", return_value=fake):
        data = client.get("/settings/weather").json()
        assert data["observed_at"] == "2024-01-01T09:00:00+09:00"
        assert data["pressure_hpa"] == 1014 and data["pressure_site"]
        fake.json.return_value = {}
        assert client.get("/settings/weather").status_code == 502


def test_versioned_task_lifecycle_does_not_create_diary() -> None:
    path = "/notebook/tasks/" + "abc1" * 8
    task = {"title": "図書館へ", "day": DAY, "done": False, "version": 0}
    assert client.put(path, json=task).json()["version"] == 1
    assert client.put(path, json=task).status_code == 409
    task.update(done=True, version=1)
    assert client.put(path, json=task).json()["version"] == 2
    assert client.get("/notebook/tasks").json()[0]["done"] is True
    assert client.delete(path, params={"version": 1}).status_code == 409
    assert client.delete(path, params={"version": 2}).status_code == 204
    assert client.get("/notebook/tasks").json() == []
    assert client.get("/entries").json() == []


def test_erase_version_and_empty_analysis() -> None:
    row = client.put(PAGE, json={"expected_updated_at": None, "sleep_minutes": 123}).json()
    assert client.post(f"/entries/{row['id']}/analysis").status_code == 422
    revised = client.put(
        PAGE, json={"expected_updated_at": row["updated_at"], "sleep_minutes": 1440}
    ).json()
    assert revised["sleep_hours"] == 24
    assert client.delete(PAGE, params={"version": row["updated_at"]}).status_code == 409
    assert client.delete(PAGE, params={"version": revised["updated_at"]}).status_code == 204
    assert client.get("/entries").json() == []


@pytest.mark.parametrize(
    ("day2", "site", "time", "source", "wanted"),
    [
        ("2024-03-01", "京都", "09:59", "manual", -8),
        ("2024-03-02", "京都", "09:30", "manual", None),
        ("2024-03-01", "神戸", "09:30", "manual", None),
        ("2024-03-01", "京都", "10:00", "manual", None),
        ("2024-03-01", "京都", None, "manual", None),
        ("2024-03-01", "京都", "09:30", "openweather", None),
    ],
)
def test_mentor_shares_only_comparable_delta(
    day2: str, site: str, time: str | None, source: str, wanted: int | None
) -> None:
    first = {
        "diary_text": "散歩した",
        "pressure_hpa": 1016,
        "location_name": "京都",
        "pressure_time": "09:00",
        "pressure_source": "manual",
        "expected_updated_at": None,
    }
    second = {
        **first,
        "diary_text": "翌日",
        "pressure_hpa": 1008,
        "location_name": site,
        "pressure_time": time,
        "pressure_source": source,
        "pressure_site": site,
    }
    a = client.put(PAGE, json=first).json()
    b = client.put("/notebook/pages/" + day2, json=second).json()
    get_settings().gemini_api_key = "test"
    fake = Mock(status_code=200)
    fake.json.return_value = {"candidates": [{"content": {"parts": [{"text": '{"points":[]}'}]}}]}
    request = {
        "question": "気圧が下がった日は？",
        "metric": "delta",
        "sources": [{"id": r["id"], "updated_at": r["updated_at"]} for r in (a, b)],
    }
    with patch("app.services.mentor.httpx.post", return_value=fake) as send:
        assert client.post("/notebook/mentor", json=request).json() == {"points": []}
        args = json.loads(send.call_args.kwargs["json"]["contents"][0]["parts"][0]["text"])
        assert args["日記"][0]["比較項目の値"] is None
        assert args["日記"][1]["比較項目の値"] == wanted
        request["sources"] = request["sources"][1:]
        client.post("/notebook/mentor", json=request)
        args = json.loads(send.call_args.kwargs["json"]["contents"][0]["parts"][0]["text"])
        assert len(args["日記"]) == 1 and args["日記"][0]["比較項目の値"] is None


def test_summary_keeps_self_mood_and_rejects_malformed_response() -> None:
    row = client.put(
        PAGE,
        json={"expected_updated_at": None, "diary_text": "つらい。後で達成感もあった。", "self_mood": 6},
    ).json()
    get_settings().gemini_api_key = "test"
    fake = Mock(status_code=200)
    generated = {"keywords": ["達成感", "書かれていない言葉"], "summary": "つらさと達成感があった。"}
    fake.json.return_value = {"candidates": [{"content": {"parts": [{"text": json.dumps(generated)}]}}]}
    path = f"/entries/{row['id']}/analysis"
    with patch("app.services.ai_analysis_service.httpx.post", return_value=fake) as send:
        result = client.post(path, params={"version": row["updated_at"]}).json()
        assert "mood_score" not in str(send.call_args.kwargs["json"])
        assert result["keywords"] == ["達成感"]
        assert "params" not in send.call_args.kwargs
        assert (
            result["self_mood"] == 6
            and result["mood_score"] is None
            and result["ai_summary"] == generated["summary"]
        )
        assert client.post(path, params={"version": row["updated_at"]}).status_code == 409
        fake.json.return_value = {"candidates": [{"content": {"parts": [{"text": "null"}]}}]}
        assert client.post(path).status_code == 503
        assert client.get("/entries").json()[0]["ai_summary"] == generated["summary"]


def test_html_entry_points_are_standalone_and_in_sync() -> None:
    import runpy

    root = Path(__file__).resolve().parents[1]
    bundle = runpy.run_path(str(root / "frontend" / "notebook" / "build.py"))["build"]()
    assert bundle == (root / "index.html").read_text(encoding="utf-8")
    assert 'data-mode="local"' in bundle and "<script src=" not in bundle
    assert client.get("/").text == bundle.replace('data-mode="local"', 'data-mode="server"', 1)


def test_legacy_chat_never_sends_unselected_records() -> None:
    from datetime import datetime
    from zoneinfo import ZoneInfo

    day = datetime.now(ZoneInfo("Asia/Tokyo")).date().isoformat()
    row = client.put(
        "/notebook/pages/" + day,
        json={
            "expected_updated_at": None,
            "diary_text": "内緒の散歩",
            "self_mood": 9,
            "weather": "特別な天気",
        },
    ).json()
    get_settings().gemini_api_key = "test"
    fake = Mock(status_code=200)
    fake.json.return_value = {"candidates": [{"content": {"parts": [{"text": "了解"}]}}]}
    with patch("app.services.consult_service.httpx.post", return_value=fake) as send:
        for payload in ({}, {"entry_ids": []}):
            client.post("/ai/consult", json={"message": "読み返したい", **payload}).raise_for_status()
            body = str(send.call_args.kwargs["json"])
            assert "特別な天気" not in body and "内緒の散歩" not in body
        client.post(
            "/ai/consult", json={"message": "読み返したい", "entry_ids": [row["id"]]}
        ).raise_for_status()
        assert "内緒の散歩" in str(send.call_args.kwargs["json"])
    for url in ("/", "/settings", "/entries", "/notebook/tasks"):
        assert client.get(url).headers["cache-control"] == "no-store"


def test_account_isolation_and_revocation() -> None:
    creds = {"username": "reader2", "password": "not-my-real-password"}
    other = TestClient(app)
    for path in (
        "/entries",
        "/settings",
        "/notebook/tasks",
        "/notebook/services",
        "/settings/weather",
        "/auth/me",
    ):
        assert other.get(path).status_code == 401
    assert other.put(PAGE, json={}).status_code == 401
    first = client.put(PAGE, json={"expected_updated_at": None, "diary_text": "Aだけの本文"}).json()
    task = "/notebook/tasks/" + "a" * 32
    data = {"day": DAY, "title": "Aの用件", "done": False, "version": 0}
    client.put(task, json=data).raise_for_status()
    client.put(
        "/settings", json={"location_name": "Aの地点", "latitude": 35, "longitude": 135}
    ).raise_for_status()
    token = other.post("/auth/register", json=creds).json()["token"]
    other.headers["Authorization"] = "Bearer " + token
    assert other.get("/entries").json() == []
    assert other.get("/settings").json()["location_name"] != "Aの地点"
    assert other.get("/notebook/tasks").json() == []
    assert other.put(task, json={**data, "version": 1}).status_code == 409
    assert other.delete(task + "?version=1").status_code == 409
    path = f"/entries/{first['id']}"
    assert other.get(path).status_code == 404
    assert other.delete(path).status_code == 404
    assert other.put(path, json={"diary_text": "変更"}).status_code == 404
    assert other.post(path + "/analysis").status_code == 404
    assert other.delete(PAGE, params={"version": first["updated_at"]}).status_code == 409
    assert (
        other.post(
            "/notebook/mentor",
            json={
                "question": "何をした？",
                "metric": "weather",
                "sources": [{"id": first["id"], "updated_at": first["updated_at"]}],
            },
        ).status_code
        == 409
    )
    other.put(PAGE, json={"expected_updated_at": None, "diary_text": "Bだけの本文"}).raise_for_status()
    assert client.get("/entries").json()[0]["diary_text"] == "Aだけの本文"
    assert other.post("/auth/logout").status_code == 204
    assert other.get("/entries").status_code == 401
    assert other.post("/auth/login", json={**creds, "password": "invalid-123"}).status_code == 401
    other.headers["Authorization"] = "Bearer " + other.post("/auth/login", json=creds).json()["token"]
    assert other.get("/entries").json()[0]["diary_text"] == "Bだけの本文"


def test_sliding_cookie_and_wrong_tab():
    import time

    browser = TestClient(app, base_url="https://testserver")
    browser.headers["X-Notebook"] = "open"
    credentials = {"username": "test-user", "password": "sample-login-123"}
    reply = browser.post("/auth/login", json=credentials)
    assert "token" not in reply.json()
    assert {"secure", "httponly", "max-age=2592000"} <= set(reply.headers["set-cookie"].lower().split("; "))
    first = browser.get("/auth/me").json()
    assert browser.get("/entries").status_code == 401
    browser.headers["X-Notebook"] = first["binding"]
    now = int(time.time())
    with patch("app.routers.auth.time", Mock(time=lambda: now + 29 * 86400)):
        renewed = browser.get("/auth/me").json()
        assert renewed["expires"] == now + 59 * 86400
    with patch("app.routers.auth.time", Mock(time=lambda: renewed["expires"])):
        assert browser.get("/entries").status_code == 401
    browser.headers["X-Notebook"] = "open"
    browser.post("/auth/register", json=dict(credentials, username="second-user")).raise_for_status()
    browser.headers["X-Notebook"] = first["binding"]
    assert browser.put(PAGE, json={"expected_updated_at": None, "diary_text": "old tab"}).status_code == 401


def test_recovery_is_single_use_and_revokes_sessions():
    browser = TestClient(app)
    credentials = {"username": "test-user", "password": "sample-login-123"}

    def login():
        browser.headers["Authorization"] = (
            "Bearer " + browser.post("/auth/login", json=credentials).json()["token"]
        )

    login()
    assert client.post("/auth/recovery", json={"password": "wrong-password"}).status_code == 403

    def issue_code():
        return client.post("/auth/recovery", json={"password": credentials["password"]}).json()["code"]

    old, current = issue_code(), issue_code()
    body = dict(credentials, password="new-pass-123", code=current)
    assert browser.post("/auth/reset", json=dict(body, code=old)).status_code == 400
    assert browser.post("/auth/reset", json=body).status_code == 204
    assert browser.post("/auth/reset", json=body).status_code == 400
    assert client.get("/entries").status_code == browser.get("/entries").status_code == 401
    assert browser.post("/auth/login", json=credentials).status_code == 401
    credentials["password"] = body["password"]
    login()
    assert browser.post("/auth/logout-all").status_code == 204
    assert browser.get("/entries").status_code == 401


def test_google_login(monkeypatch):
    from urllib.parse import parse_qs, urlsplit

    cfg = get_settings()
    monkeypatch.setattr(cfg, "google_client_id", "example-client")
    monkeypatch.setattr(cfg, "google_client_secret", "example-secret")
    monkeypatch.setattr(cfg, "google_redirect_uri", "https://testserver/auth/google/callback")
    browser = TestClient(app, base_url="https://testserver", follow_redirects=False)
    for valid in (False, True):
        auth = browser.get("/auth/google/start")
        params = parse_qs(urlsplit(auth.headers["location"]).query)
        assert params["code_challenge_method"] == ["S256"]
        path = "/auth/google/callback?code=test&state=" + params["state"][0]
        assert browser.get(path + "bad").headers["location"] == "/?login=failed"
        with (
            patch("app.routers.google_login.httpx.post") as post,
            patch("app.routers.google_login.verify_oauth2_token") as verify,
        ):
            post.return_value.json.return_value = {"id_token": "test"}
            verify.return_value = {"nonce": params["nonce"][0] if valid else "wrong", "sub": "1234"}
            assert browser.get(path).headers["location"] == ("/" if valid else "/?login=failed")
            assert browser.get(path).headers["location"] == "/?login=failed"
    me = browser.get("/auth/me", headers={"X-Notebook": "open"}).json()
    assert me["username"].startswith("google:") and me["id"] != client.get("/auth/me").json()["id"]


def test_verified_email_recovery(monkeypatch):
    from app.routers import mailbox

    sent = []
    monkeypatch.setattr(mailbox, "enabled", lambda: True)
    monkeypatch.setattr(
        mailbox, "send", lambda email, code, purpose: sent.append((email, code, purpose)) or True
    )
    mail = {"email": "trial@example.org"}
    req = {**mail, "username": "test-user"}
    reset = {"username": "test-user", "password": "replacement-123"}
    assert client.post("/auth/email/request", json=req).status_code == 202
    assert not sent
    assert client.post("/auth/email/start", json=dict(mail, password="sample-login-123")).status_code == 204
    verify = sent[-1][1]
    assert client.post("/auth/reset", json=dict(reset, code=verify)).status_code == 400
    assert client.post("/auth/email/confirm", json={"code": verify}).status_code == 204
    assert client.post("/auth/email/confirm", json={"code": verify}).status_code == 400
    assert client.get("/auth/me").json()["email"] == mail["email"]
    assert client.post("/auth/email/request", json=dict(req, email="fake@example.org")).status_code == 202
    assert len(sent) == 1
    client.post("/auth/email/request", json=req).raise_for_status()
    with patch.object(mailbox, "time", Mock(time=lambda: 9999999999)):
        assert client.post("/auth/reset", json=dict(reset, code=sent[-1][1])).status_code == 400
    assert client.post("/auth/reset", json=dict(reset, code=sent[-1][1])).status_code == 204
    assert client.get("/entries").status_code == 401
    assert client.post("/auth/reset", json=dict(reset, code=sent[-1][1])).status_code == 400
    assert client.post("/auth/login", json=reset).status_code == 200


def test_sealed_owner_and_version():
    path = "/auth/sealed"
    book = {"version": 0, "blob": "x" * 100}
    assert client.put(path, json=book).status_code == 200
    assert client.put(path, json=book).status_code == 409
    other = TestClient(app)
    assert other.get(path).status_code == 401
    token = other.post("/auth/register", json={"username": "other", "password": "testing-secret"}).json()[
        "token"
    ]
    other.headers["Authorization"] = "Bearer " + token
    assert other.get(path).json()["blob"] is None
    assert other.put(path, json=dict(book, version=1)).status_code == 409
    assert client.get(path).json()["blob"] == book["blob"]


def test_google_local_file(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    for key in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI"):
        monkeypatch.delenv(key, raising=False)
    path = tmp_path / "google-oauth.json"
    redirect = "http://localhost:8503/auth/google/callback"
    path.write_text(
        json.dumps({"web": {"client_id": "test", "client_secret": "fake", "redirect_uris": [redirect]}})
    )
    cfg = get_settings.__wrapped__()
    assert cfg.google_client_id == "test" and cfg.google_redirect_uri == redirect


def test_google_origin_and_secret(monkeypatch):
    cfg = get_settings()
    monkeypatch.setattr(cfg, "google_client_id", "sample-id")
    monkeypatch.setattr(cfg, "google_client_secret", "test-only-secret")
    monkeypatch.setattr(cfg, "google_redirect_uri", "http://localhost:8503/auth/google/callback")
    for host, expected in [("localhost", 303), ("127.0.0.1", 400)]:
        web = TestClient(app, base_url=f"http://{host}:8503", follow_redirects=False)
        status = web.get("/auth/google/status")
        assert status.json() == {"enabled": True, "same_origin": expected == 303}
        result = web.get("/auth/google/start")
        assert result.status_code == expected
        assert cfg.google_client_secret not in status.text + result.text + str(result.headers)
