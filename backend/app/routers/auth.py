"""個人別の認証。旧版の所有者ID 1は自動割り当てしない。"""

import hashlib
import secrets
import time
from threading import BoundedSemaphore, Lock
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import String, delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.database import Base, get_db

router = APIRouter(prefix="/auth")
RawDb = Annotated[Session, Depends(get_db)]
TTL = 12 * 3600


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


def authenticated(request: Request, db: RawDb) -> Session:
    header = request.headers.get("authorization", "")
    login = db.get(Login, digest(header[7:])) if header.startswith("Bearer ") else None
    if not login or login.expires <= time.time():
        raise HTTPException(401, "ログインし直してください。")
    user = db.get(Account, login.user_id)
    if not user:
        raise HTTPException(401, "ログインし直してください。")
    db.info.update(uid=user.id, name=user.name, login=login)
    return db


DbSession = Annotated[Session, Depends(authenticated)]
_attempts: dict[str, list[float]] = {}
_lock = Lock()


def issue(data: Credentials, db: Session, create: bool) -> dict:
    name = data.username.lower()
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
    token = secrets.token_urlsafe(32)
    db.execute(delete(Login).where(Login.expires <= now))
    db.add(Login(digest=digest(token), user_id=user.id, expires=now + TTL))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "このユーザー名は使えません。") from None
    with _lock:
        _attempts.pop(name, None)
    return {"token": token, "username": name, "expires": now + TTL}


@router.post("/register")
def register(data: Credentials, db: RawDb) -> dict:
    return issue(data, db, True)


@router.post("/login")
def login(data: Credentials, db: RawDb) -> dict:
    return issue(data, db, False)


@router.get("/me")
def me(db: DbSession) -> dict:
    return {"username": db.info["name"], "id": db.info["uid"], "expires": db.info["login"].expires}


@router.post("/logout", status_code=204)
def logout(db: DbSession) -> None:
    db.delete(db.info["login"])
    db.commit()
