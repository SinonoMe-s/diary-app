"""FastAPIアプリケーションのエントリーポイント。"""

from collections.abc import Awaitable, Callable
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse

from app.database import engine, initialize_database
from app.routers import (
    ai,
    auth,
    entries,
    google_login,
    mailbox,
    notebook,
    sealed,
    settings,
    tasks,
)

# 必要なテーブルと互換性のある任意列を追加する。
initialize_database(engine)

app = FastAPI(title="日々のノート API", version="0.2.0")

app.include_router(auth.router)
app.include_router(mailbox.router)
app.include_router(sealed.router)
app.include_router(google_login.router)
app.include_router(entries.router)
app.include_router(settings.router)
app.include_router(ai.router)
app.include_router(notebook.router)
app.include_router(tasks.router)


@app.exception_handler(RequestValidationError)
async def invalid_input(request: Request, exc: RequestValidationError) -> JSONResponse:
    """エラー応答にパスワードや本文を含めない。"""
    message = (
        "ユーザー名は半角英数字・_・- で3〜40文字、パスワードは10〜128文字で入力してください。"
        if request.url.path.startswith("/auth/")
        else "入力した値と日付を確認してください。"
    )
    return JSONResponse(status_code=422, content={"detail": message})


@app.middleware("http")
async def private_responses(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    """本文や観測地点などをHTTPキャッシュに残さない。"""
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Content-Security-Policy"] = "frame-ancestors 'none'; base-uri 'none'; object-src 'none'"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@app.get("/", include_in_schema=False)
def notebook_page() -> Response:
    """単体版と同じ画面を、同一ホストのAPIにだけ接続する。"""
    html = (Path(__file__).resolve().parents[2] / "index.html").read_text(encoding="utf-8")
    return HTMLResponse(html.replace('data-mode="local"', 'data-mode="server"', 1))


@app.get("/health", tags=["health"])
def health_check() -> dict[str, str]:
    """ヘルスチェック用エンドポイント。"""
    return {"status": "ok"}
