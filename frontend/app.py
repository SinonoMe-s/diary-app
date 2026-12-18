"""従来のStreamlit起動方法でも、単体版と同一の手帳画面を使う。"""

import re
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
from urllib.parse import urlsplit

import requests
import streamlit as st
import streamlit.components.v1 as components
from config import API_BASE_URL

ROOT = Path(__file__).resolve().parents[1]
ALLOWED = {
    "GET": r"/(?:auth/me|entries|notebook/(?:services|tasks)|settings(?:/weather)?)",
    "PUT": r"/(?:settings|notebook/pages/\d{4}-\d{2}-\d{2}|notebook/tasks/[a-f0-9]{32})",
    "DELETE": r"/notebook/(?:pages/\d{4}-\d{2}-\d{2}|tasks/[a-f0-9]{32})",
    "POST": r"/(?:auth/(?:register|login|logout|logout-all|recovery|reset|email/(?:start|confirm|request))|notebook/mentor|entries/\d+/analysis)",
}


@st.cache_resource(show_spinner=False)
def component_folder(html: str, bridge: str) -> TemporaryDirectory:
    """手帳のHTML以外をコンポーネントの配信対象に含めない。"""
    cache = ROOT / ".work"
    cache.mkdir(exist_ok=True)
    directory = TemporaryDirectory(prefix="notebook-", dir=cache)
    markup = html.replace('data-mode="local"', 'data-mode="server"', 1)
    markup = markup.replace("<script>", f"<script>\n{bridge}\n", 1)
    (Path(directory.name) / "index.html").write_text(markup, encoding="utf-8")
    return directory


def request_api(message: dict[str, Any]) -> dict[str, Any]:
    """同じバックエンドの手帳用エンドポイントだけを許可する。"""
    method = message.get("method")
    path = message.get("path")
    if not isinstance(method, str) or not isinstance(path, str) or method not in ALLOWED:
        return {"status": 400}
    url = urlsplit(path)
    if url.scheme or url.netloc or url.fragment or not re.fullmatch(ALLOWED[method], url.path):
        return {"status": 400}
    try:
        reply = requests.request(
            method,
            API_BASE_URL.rstrip("/") + path,
            json=message.get("data"),
            headers={"Authorization":"Bearer "+str(message["token"])} if message.get("token") else {},
            timeout=(3, 36),
            allow_redirects=False,
        )
        return {"status": reply.status_code, "body": reply.json() if reply.content else None}
    except (requests.RequestException, ValueError):
        return {"status": 503, "body": {"detail": "日記のサーバーに接続できませんでした。"}}


def respond() -> None:
    """再描画で同一リクエストを重複送信しない。"""
    request = st.session_state.get("notebook")
    if not isinstance(request, dict) or not request.get("id"):
        return
    if st.session_state.get("notebook_response", {}).get("id") == request["id"]:
        return
    st.session_state.notebook_response = {"id": request["id"], **request_api(request)}


st.set_page_config(page_title="日々のノート", layout="wide", initial_sidebar_state="collapsed")
st.html("""
<style>
[data-testid="stHeader"],[data-testid="stToolbar"] { display:none }
.stMainBlockContainer { max-width:none; padding:0; }
iframe[title$=".notebook"] { display:block; width:100%; height:100dvh; border:0 }
[data-testid="stMain"] { overflow:hidden }
</style>""")
folder = component_folder(
    (ROOT / "index.html").read_text(encoding="utf-8"),
    (ROOT / "frontend" / "streamlit_bridge.js").read_text(encoding="utf-8"),
)
notebook = components.declare_component("notebook", path=folder.name)
notebook(key="notebook", response=st.session_state.get("notebook_response"), on_change=respond)
