"""端末で暗号化済みの手帳を所有者別に同期する。"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.routers.auth import DbSession

router = APIRouter(prefix="/auth/sealed")


class Sealed(Base):
    __tablename__ = "sealed_books"
    uid: Mapped[int] = mapped_column(primary_key=True)
    version: Mapped[int]
    blob: Mapped[str]


class Book(BaseModel):
    version: int = Field(ge=0)
    blob: str = Field(min_length=64, max_length=8000000)


@router.get("")
def read(db: DbSession):
    book = db.get(Sealed, db.info["uid"])
    return {"version": book.version, "blob": book.blob} if book else {"version": 0, "blob": None}


@router.put("")
def write(data: Book, db: DbSession):
    uid = db.info["uid"]
    conflict = HTTPException(409, "別の端末で更新されました。再読み込みしてください。")
    if data.version == 0:
        db.add(Sealed(uid=uid, version=1, blob=data.blob))
    elif not db.execute(
        update(Sealed)
        .where(Sealed.uid == uid, Sealed.version == data.version)
        .values(version=data.version + 1, blob=data.blob)
    ).rowcount:
        raise conflict
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise conflict from None
    return {"version": data.version + 1}
