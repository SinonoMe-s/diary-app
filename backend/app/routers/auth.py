"""個人別の認証。旧版の所有者ID 1は自動割り当てしない。"""

import hashlib
import secrets
import time
from threading import BoundedSemaphore, Lock
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import String, delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.database import Base, get_db

router = APIRouter(prefix="/auth")
RawDb = Annotated[Session, Depends(get_db)]
TTL = 30 * 86400
COOKIE = "hibi_login"


def set_cookie(response: Response, request: Request, token: str) -> None:
    response.set_cookie(
        COOKIE, token, max_age=TTL, httponly=True, samesite="lax", secure=request.url.scheme == "https"
    )


class Recovery(Base):
    __tablename__ = "recovery_codes"
    user_id: Mapped[int] = mapped_column(primary_key=True)
    code_hash: Mapped[str]


class Reset(BaseModel):
    username: str = Field(pattern=r"^[a-zA-Z0-9_-]{3,40}$")
    code: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=10, max_length=128)


class Proof(BaseModel):
    password: str = Field(min_length=10, max_length=128)


class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(40), unique=True)
    salt: Mapped[str]
    password_hash: Mapped[str]


class Login(Base):
    __tablename__ = "logins"
    digest: Mapped[str] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(index=True)
    expires: Mapped[int]


class Credentials(BaseModel):
    username: str = Field(pattern=r"^[a-zA-Z0-9_-]{3,40}$")
    password: str = Field(min_length=10, max_length=128)


_hash_slots = BoundedSemaphore(2)


def derive(password: str, salt: str) -> str:
    with _hash_slots:
        return hashlib.scrypt(
            password.encode(), salt=bytes.fromhex(salt), n=32768, r=8, p=3, maxmem=67108864
        ).hex()


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def authenticated(request: Request, response: Response, db: RawDb) -> Session:
    header = request.headers.get("authorization", "")
    browser = not header
    token = request.cookies.get(COOKIE, "") if browser else header.removeprefix("Bearer ")
    login = db.get(Login, digest(token)) if token else None
    if browser and login:
        check = request.headers.get("x-notebook", "")
        bootstrap = request.url.path == "/auth/me" and check == "open"
        if not bootstrap and check != login.digest:
            raise HTTPException(401, "ログイン中のアカウントが変わりました。")
    if not login or login.expires <= time.time():
        raise HTTPException(401, "ログインし直してください。")
    user = db.get(Account, login.user_id)
    if not user:
        raise HTTPException(401, "ログインし直してください。")
    now = int(time.time())
    if login.expires < now + TTL:
        # 条件付き更新で失効済みのセッションは延長しない。
        changed = db.execute(
            update(Login)
            .where(Login.digest == login.digest, Login.expires > now, Login.expires < now + TTL)
            .values(expires=now + TTL)
        )
        db.commit()
        if not db.get(Login, digest(token)):
            raise HTTPException(401, "ログインし直してください。")
        if browser and changed.rowcount:
            set_cookie(response, request, token)
    db.info.update(uid=user.id, name=user.name, login=login)
    return db


DbSession = Annotated[Session, Depends(authenticated)]
_attempts: dict[str, list[float]] = {}
_lock = Lock()


def throttle(name: str) -> None:
    now = int(time.time())
    with _lock:
        if len(_attempts) >= 1000:
            for old in [key for key, times in _attempts.items() if times[-1] <= now - 300]:
                del _attempts[old]
            if len(_attempts) >= 1000 and name not in _attempts:
                raise HTTPException(429, "時間をおいて再試行してください。")
        recent = [t for t in _attempts.get(name, []) if t > now - 300]
        if len(recent) >= 8:
            raise HTTPException(429, "5分ほど待ってから再試行してください。")
        _attempts[name] = recent + [now]


def lock_password(db: Session, user: Account) -> None:
    """照合中にパスワードが変更された場合に古い認証情報を拒否する。"""
    matched = db.execute(
        update(Account)
        .where(Account.id == user.id, Account.password_hash == user.password_hash)
        .values(salt=user.salt)
    )
    if not matched.rowcount:
        raise HTTPException(401, "再ログインしてください。")


def issue(data: Credentials, db: Session, create: bool, request: Request, response: Response) -> dict:
    name = data.username.lower()
    throttle(name)
    user = db.scalar(select(Account).where(Account.name == name))
    salt = user.salt if user else secrets.token_hex(16)
    hashed = derive(data.password, salt)
    if create:
        if user:
            raise HTTPException(409, "このユーザー名は使えません。")
        user = Account(id=secrets.randbelow(2**52) + 2, name=name, salt=salt, password_hash=hashed)
        db.add(user)
    elif not user or not secrets.compare_digest(user.password_hash, hashed):
        raise HTTPException(401, "ユーザー名またはパスワードが違います。")
    if not create:
        lock_password(db, user)
    return new_session(user, db, request, response)


def new_session(
    user: Account, db: Session, request: Request, response: Response, google: bool = False
) -> dict:
    now = int(time.time())
    name = user.name
    token = secrets.token_urlsafe(32)
    browser = google or request.headers.get("x-notebook") == "open"
    if browser and request.cookies.get(COOKIE):
        db.execute(delete(Login).where(Login.digest == digest(request.cookies[COOKIE])))
    db.execute(delete(Login).where(Login.expires <= now))
    db.add(Login(digest=digest(token), user_id=user.id, expires=now + TTL))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "このユーザー名は使えません。") from None
    with _lock:
        _attempts.pop(name, None)
    if browser:
        set_cookie(response, request, token)
        return {"username": name, "expires": now + TTL}
    return {"token": token, "username": name, "expires": now + TTL}


@router.post("/register")
def register(data: Credentials, db: RawDb, request: Request, response: Response) -> dict:
    return issue(data, db, True, request, response)


@router.post("/login")
def login(data: Credentials, db: RawDb, request: Request, response: Response) -> dict:
    return issue(data, db, False, request, response)


@router.get("/me")
def me(db: DbSession) -> dict:
    from app.routers.mailbox import Mailbox, enabled
    from app.routers.sealed import Sealed

    box = db.get(Mailbox, db.info["uid"])
    return {
        "email_enabled": enabled(),
        "email": box.email if box else None,
        "sealed": db.scalar(select(Sealed.uid).where(Sealed.uid == db.info["uid"])) is not None,
        "binding": db.info["login"].digest,
        "username": db.info["name"],
        "id": db.info["uid"],
        "expires": db.info["login"].expires,
    }


@router.post("/logout", status_code=204)
def logout(db: DbSession, response: Response) -> None:
    response.delete_cookie(COOKIE)
    db.delete(db.info["login"])
    db.commit()


@router.post("/recovery")
def recovery(data: Proof, db: DbSession) -> dict:
    """現在のパスワードを再確認し、以前の復旧コードを置き換える。"""
    user = db.get(Account, db.info["uid"])
    throttle("proof:" + user.name)
    if user.name.startswith("google:") or not secrets.compare_digest(
        derive(data.password, user.salt), user.password_hash
    ):
        raise HTTPException(403, "現在のパスワードを確認してください。")
    lock_password(db, user)
    code = secrets.token_hex(16)
    db.merge(Recovery(user_id=user.id, code_hash=digest(code)))
    db.commit()
    return {"code": code}


@router.post("/reset", status_code=204)
def reset(data: Reset, db: RawDb) -> None:
    """コードの消費、パスワード変更、全端末の失効をまとめて確定する。"""
    throttle("reset:" + data.username.lower())
    user = db.scalar(select(Account).where(Account.name == data.username.lower()))
    from app.routers.mailbox import Challenge, consume

    if not user or not (
        consume(db, user.id, data.code, "reset")
        or db.execute(
            delete(Recovery).where(
                Recovery.user_id == user.id, Recovery.code_hash == digest(data.code.strip().lower())
            )
        ).rowcount
    ):
        raise HTTPException(400, "ユーザー名と復旧コードを確認してください。")
    db.execute(delete(Recovery).where(Recovery.user_id == user.id))
    db.execute(delete(Challenge).where(Challenge.uid == user.id))
    user.salt = secrets.token_hex(16)
    user.password_hash = derive(data.password, user.salt)
    db.execute(delete(Login).where(Login.user_id == user.id))
    db.commit()


@router.post("/logout-all", status_code=204)
def logout_all(db: DbSession, response: Response) -> None:
    db.execute(delete(Login).where(Login.user_id == db.info["uid"]))
    db.commit()
    response.delete_cookie(COOKIE)
