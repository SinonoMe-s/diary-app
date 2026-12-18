"""Google OpenID Connect。既存アカウントとメールアドレスで自動統合しない。"""

import secrets
import time
from urllib.parse import urlencode, urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.id_token import verify_oauth2_token
from sqlalchemy import delete, select
from sqlalchemy.orm import Mapped, mapped_column

from app.config import get_settings
from app.database import Base
from app.routers.auth import Account, RawDb, digest, new_session

router = APIRouter(prefix="/auth/google")


class Pending(Base):
    __tablename__ = "google_requests"
    state_hash: Mapped[str] = mapped_column(primary_key=True)
    verifier: Mapped[str]
    nonce: Mapped[str]
    expires: Mapped[int]


@router.get("/status")
def status(request: Request) -> dict:
    config = get_settings()
    dest = urlsplit(config.google_redirect_uri or "")
    return {
        "same_origin": (request.url.scheme, request.url.netloc) == (dest.scheme, dest.netloc),
        "enabled": bool(
            config.google_client_id
            and config.google_client_secret
            and dest.hostname
            and dest.username is None
            and (
                dest.scheme == "https"
                or (dest.scheme == "http" and dest.hostname in {"localhost", "127.0.0.1"})
            )
            and dest.path == "/auth/google/callback"
            and not dest.query
            and not dest.fragment
        ),
    }


@router.get("/start")
def start(db: RawDb, request: Request) -> RedirectResponse:
    import base64
    import hashlib

    if not status(request)["enabled"]:
        raise HTTPException(503, "Googleログインは未設定です。")
    if not status(request)["same_origin"]:
        raise HTTPException(400, "Googleログインの転送先と同じURLから開いてください。")
    c = get_settings()
    state, nonce, verifier = [secrets.token_urlsafe(40) for _ in range(3)]
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    db.execute(delete(Pending).where(Pending.expires <= time.time()))
    db.add(
        Pending(state_hash=digest(state), verifier=verifier, nonce=nonce, expires=int(time.time()) + 600)
    )
    db.commit()
    response = RedirectResponse(
        "https://accounts.google.com/o/oauth2/v2/auth?"
        + urlencode(
            {
                "client_id": c.google_client_id,
                "redirect_uri": c.google_redirect_uri,
                "response_type": "code",
                "scope": "openid",
                "state": state,
                "nonce": nonce,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
                "prompt": "select_account",
            }
        ),
        303,
    )
    response.set_cookie(
        "hibi_state",
        state,
        max_age=600,
        httponly=True,
        samesite="lax",
        secure=c.google_redirect_uri.startswith("https:"),
    )
    return response


@router.get("/callback")
def callback(db: RawDb, request: Request, state: str = "", code: str = "") -> RedirectResponse:
    failed = RedirectResponse("/?login=failed", 303)
    if (
        not status(request)["enabled"]
        or not status(request)["same_origin"]
        or not code
        or not state
        or request.cookies.get("hibi_state") != state
    ):
        return failed
    pending = db.get(Pending, digest(state))
    if not pending or pending.expires <= time.time():
        return failed
    nonce, verifier = pending.nonce, pending.verifier
    if not db.execute(delete(Pending).where(Pending.state_hash == digest(state))).rowcount:
        return failed
    db.commit()
    c = get_settings()
    try:
        exchange = httpx.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": c.google_client_id,
                "client_secret": c.google_client_secret,
                "redirect_uri": c.google_redirect_uri,
                "grant_type": "authorization_code",
                "code_verifier": verifier,
            },
            timeout=10,
        )
        exchange.raise_for_status()
        claims = verify_oauth2_token(exchange.json()["id_token"], GoogleRequest(), c.google_client_id)
        if (
            claims.get("nonce") != nonce
            or not claims.get("sub")
            or claims.get("azp", c.google_client_id) != c.google_client_id
        ):
            return failed
        name = "google:" + digest(claims["sub"])[:32]
    except (httpx.HTTPError, GoogleAuthError, KeyError, ValueError, TypeError):
        return failed
    user = db.scalar(select(Account).where(Account.name == name))
    if not user:
        user = Account(
            id=secrets.randbelow(2**52) + 2, name=name, salt=secrets.token_hex(16), password_hash="!"
        )
        db.add(user)
    reply = RedirectResponse("/", 303)
    reply.delete_cookie("hibi_state")
    new_session(user, db, request, reply, google=True)
    return reply
