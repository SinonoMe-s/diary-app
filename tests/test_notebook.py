"""実データや本番のキーに触れず、旧DBと手帳APIを検証する。"""

import json
import os
from pathlib import Path
import sys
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
    get_settings().gemini_api_key = get_settings().weather_api_key = None


def test_migrate_without_rewriting_legacy_values(tmp_path: Path) -> None:
    old = create_engine(f"sqlite:///{tmp_path}/legacy.db")
    with old.begin() as conn:
        conn.execute(text("CREATE TABLE diary_entries (id INTEGER PRIMARY KEY, mood_score INTEGER, diary_text TEXT)"))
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
    after = {"diary_text": "夜、ほっとした。", "sleep_minutes": 431, "self_mood": 1,
             "expected_updated_at": first["updated_at"]}
    second = client.put(PAGE, json=after).json()
    assert round(second["sleep_hours"] * 60) == 431
    assert second["id"] == first["id"] and second["diary_text"] == after["diary_text"]
    assert client.put(PAGE, json=after).status_code == 409
    after.update(expected_updated_at=second["updated_at"], sleep_minutes=None, self_mood=10)
    last = client.put(PAGE, json=after).json()
    assert last["sleep_hours"] is None and last["self_mood"] == 10
    assert len(client.get("/entries").json()) == 1


@pytest.mark.parametrize("payload", [
    {}, {"sleep_minutes": 1441}, {"sleep_minutes": -1}, {"self_mood": 0},
    {"self_mood": 11}, {"self_mood": 2.5}, {"self_mood": True}, {"weather": " "},
    {"pressure_hpa": 1200}, {"pressure_hpa": 1001, "pressure_time": "24:00"},
])
def test_bad_input(payload: dict) -> None:
    assert client.put(PAGE, json={"expected_updated_at": None, **payload}).status_code == 422


def test_legacy_preserved_and_stale_summary_invalidated() -> None:
    old = client.post("/entries", json={
        "entry_date": DAY, "diary_text": "午前はつらかった。", "mood_score": -2, "mood_label": "本人の記録",
        "ai_summary": "午前のまとめ", "keywords": ["疲れ"], "defer_analysis": True,
    }).json()
    assert old["self_mood"] is None
    with engine.begin() as conn:
        conn.execute(text("UPDATE diary_entries SET keywords = 'invalid json'"))
    assert client.get("/entries").json()[0]["keywords"] == []
    reply = client.put(PAGE, json={
        "diary_text": old["diary_text"] + "午後は達成感もあった。", "self_mood": 7,
        "expected_updated_at": old["updated_at"], "pressure_hpa": 1013, "pressure_time": "09:30",
        "pressure_source": "manual", "location_name": "京都",
    }).json()
    assert reply["self_mood"] == 7 and reply["mood_score"] == -2
    assert reply["ai_summary"] is None and reply["pressure_site"] == "京都"
    assert reply["pressure_time"] == "09:30"


def test_cited_mentor_private_selection_and_fabrication() -> None:
    one = client.put(PAGE, json={"expected_updated_at": None, "diary_text": "夜に散歩した。", "self_mood": 8,
                                 "location_name": "秘密の地名", "pressure_hpa": 978}).json()
    client.put("/notebook/pages/2024-03-01", json={"expected_updated_at": None, "diary_text": "送らない日"}).raise_for_status()
    request = {"question": "何をした？", "metric": "sleep",
               "sources": [{"id": one["id"], "updated_at": one["updated_at"]}]}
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
    fake.json.return_value = {"weather": [{"description": "晴れ"}], "main": {"pressure": 1014}, "dt": 1704067200}
    with patch.object(weather_service.httpx, "get", return_value=fake):
        data = client.get("/settings/weather").json()
        assert data["observed_at"] == "2024-01-01T09:00:00+09:00"
        assert data["pressure_hpa"] == 1014 and data["pressure_site"]
        fake.json.return_value = {}
        assert client.get("/settings/weather").status_code == 502
