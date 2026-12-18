"""手帳の保存処理。1日1件と楽観ロックで重複・上書きを防ぐ。"""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.constants import DEFAULT_USER_ID
from app.models.diary_entry import DiaryEntry
from app.schemas.notebook import PageInput


class ChangedPage(Exception):
    """読み込んだ後にページの内容が変わった。"""


def save_page(db: Session, day: date, payload: PageInput) -> DiaryEntry:
    """記録のある日も本文全体を置き換え、旧スコアは保持する。"""
    row = db.scalar(select(DiaryEntry).where(
        DiaryEntry.user_id == DEFAULT_USER_ID, DiaryEntry.entry_date == day
    ))
    version = payload.expected_updated_at
    if (row.updated_at if row else None) != version:
        raise ChangedPage()
    now = datetime.now(ZoneInfo("Asia/Tokyo")).replace(tzinfo=None)
    values = payload.model_dump(exclude={"sleep_minutes", "expected_updated_at"})
    values["sleep_hours"] = None if payload.sleep_minutes is None else payload.sleep_minutes / 60
    values["updated_at"] = now
    if row is None:
        row = DiaryEntry(user_id=DEFAULT_USER_ID, entry_date=day, created_at=now, **values)
        db.add(row)
    else:
        if payload.diary_text != row.diary_text:
            values.update(ai_summary=None, keywords=None)
        saved = db.execute(
            update(DiaryEntry)
            .where(DiaryEntry.id == row.id, DiaryEntry.updated_at == version)
            .values(**values)
        )
        if not saved.rowcount:
            db.rollback()
            raise ChangedPage()
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise ChangedPage() from error
    db.refresh(row)
    return row
