"""任意の復旧用メール。確認前のアドレスには再設定コードを送らない。"""

import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage

from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, mapped_column

from app.config import get_settings
from app.database import Base
from app.routers.auth import (
    Account,
    DbSession,
    RawDb,
    derive,
    digest,
    lock_password,
    throttle,
)

router = APIRouter(prefix="/auth/email")


class Mailbox(Base):
    __tablename__ = "verified_mail"
    uid: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str]


class Challenge(Base):
    __tablename__ = "email_challenges"
    uid: Mapped[int] = mapped_column(primary_key=True)
    purpose: Mapped[str] = mapped_column(primary_key=True)
    email: Mapped[str]
    hash: Mapped[str]
    expires: Mapped[int]


class Address(BaseModel):
    email: str = Field(
        max_length=254, pattern=r"^[a-zA-Z0-9_+%-]+(\.[a-zA-Z0-9_+%-]+)*@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$"
    )


class Bind(Address):
    password: str = Field(min_length=10, max_length=128)


class RequestReset(Address):
    username: str = Field(pattern=r"^[a-zA-Z0-9_-]{3,40}$")


class Confirm(BaseModel):
    code: str = Field(pattern="^[a-fA-F0-9]{32}$")


def enabled():
    c = get_settings()
    return bool(
        c.smtp_host and c.smtp_port in (465, 587) and c.smtp_user and c.smtp_password and c.smtp_from
    )


def send(email: str, code: str, purpose: str):
    c = get_settings()
    message = EmailMessage()
    message["From"] = c.smtp_from
    message["To"] = email
    title = "メールアドレス確認" if purpose == "verify" else "パスワード再設定"
    message["Subject"] = "日々のノート｜" + title
    message.set_content(
        f"{title}コード（15分間有効）\n\n{code}\n\nアプリ内で入力してください。他人には教えないでください。心当たりがない場合は無視してください。"
    )
    context = ssl.create_default_context()
    try:
        smtp = (
            smtplib.SMTP_SSL(c.smtp_host, 465, context=context, timeout=7)
            if c.smtp_port == 465
            else smtplib.SMTP(c.smtp_host, 587, timeout=7)
        )
        with smtp:
            if c.smtp_port == 587:
                smtp.starttls(context=context)
            smtp.login(c.smtp_user, c.smtp_password)
            smtp.send_message(message)
    except (OSError, smtplib.SMTPException):
        return False
    return True


def issue(db, uid, email, purpose):
    code = secrets.token_hex(16)
    db.execute(delete(Challenge).where(Challenge.expires <= time.time()))
    db.merge(
        Challenge(uid=uid, email=email, purpose=purpose, hash=digest(code), expires=int(time.time()) + 900)
    )
    db.commit()
    return code


def consume(db, uid, code, purpose):
    return db.scalar(
        delete(Challenge)
        .where(
            Challenge.uid == uid,
            Challenge.purpose == purpose,
            Challenge.expires > time.time(),
            Challenge.hash == digest(code.strip().lower()),
        )
        .returning(Challenge.email)
    )


def require_mail():
    if not enabled():
        raise HTTPException(503, "メール送信は未設定です。")


@router.post("/start", status_code=204)
def start(data: Bind, db: DbSession):
    require_mail()
    user = db.get(Account, db.info["uid"])
    throttle("proof:" + user.name)
    if user.name.startswith("google:") or not secrets.compare_digest(
        derive(data.password, user.salt), user.password_hash
    ):
        raise HTTPException(403, "パスワードを確認してください。")
    if db.get(Mailbox, user.id):
        raise HTTPException(409, "確認済みのメールがあります。")
    throttle("mail:" + digest(data.email.lower()))
    lock_password(db, user)
    code = issue(db, user.id, data.email, "verify")
    if not send(data.email, code, "verify"):
        raise HTTPException(502, "メールを送れませんでした。送信設定をご確認ください。")


@router.post("/confirm", status_code=204)
def confirm(data: Confirm, db: DbSession):
    uid = db.info["uid"]
    throttle("confirm:" + str(uid))
    email = consume(db, uid, data.code, "verify")
    if not email:
        raise HTTPException(400, "確認コードが無効か期限切れです。")
    db.add(Mailbox(uid=uid, email=email))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "すでに登録されています。") from None


@router.post("/request", status_code=202)
def request_reset(data: RequestReset, db: RawDb, background: BackgroundTasks):
    require_mail()
    name = data.username.lower()
    throttle("request:" + name)
    throttle("dest:" + digest(data.email.lower()))
    box = db.scalar(
        select(Mailbox)
        .join(Account, Account.id == Mailbox.uid)
        .where(Account.name == name, Mailbox.email == data.email)
    )
    if box:
        code = issue(db, box.uid, box.email, "reset")
        background.add_task(send, data.email, code, "reset")
    return {"accepted": True}
