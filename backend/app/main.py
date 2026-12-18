"""FastAPIアプリケーションのエントリーポイント。"""

from pathlib import Path

from fastapi import FastAPI, Response
from fastapi.responses import HTMLResponse

from app.database import SessionLocal, engine, initialize_database
from app.routers import ai, entries, notebook, settings, tasks
from app.services import user_settings_service

# 必要なテーブルと互換性のある任意列を追加する。
initialize_database(engine)

# user_settingsが空の場合、.envの値(無ければダミー値)で自宅地域を初期シードする
with SessionLocal() as _db:
    user_settings_service.get_or_create_settings(_db)

app = FastAPI(title="日記×AI精神状態分析アプリ API", version="0.1.0")

app.include_router(entries.router)
app.include_router(settings.router)
app.include_router(ai.router)
app.include_router(notebook.router)
app.include_router(tasks.router)


@app.get("/", include_in_schema=False)
def notebook_page() -> Response:
    """単体版と同じ画面を、同一ホストのAPIにだけ接続する。"""
    html = (Path(__file__).resolve().parents[2] / "index.html").read_text(encoding="utf-8")
    return HTMLResponse(html.replace('data-mode="local"', 'data-mode="server"', 1),
                        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


@app.get("/health", tags=["health"])
def health_check() -> dict[str, str]:
    """ヘルスチェック用エンドポイント。"""
    return {"status": "ok"}
