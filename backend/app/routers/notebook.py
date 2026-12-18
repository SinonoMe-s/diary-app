"""手帳画面専用の設定、日付指定の保存、出典付き相談。"""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.config import get_settings
from app.constants import DEFAULT_USER_ID
from app.database import get_db
from app.models.diary_entry import DiaryEntry
from app.schemas.diary_entry import DiaryEntryResponse
from app.schemas.notebook import MentorInput, MentorResponse, PageInput
from app.services import mentor, notebook
from app.services.consult_service import ConsultRateLimitError

router = APIRouter(prefix="/notebook", tags=["notebook"])
CONFLICT = "保存済みの記録が変更されています。最新の内容と比較してください。"


@router.get("/services")
def services() -> dict[str, bool]:
    """キーそのものは画面に返さない。"""
    settings = get_settings()
    return {"gemini": bool(settings.gemini_api_key), "weather": bool(settings.weather_api_key)}


@router.put("/pages/{day}", response_model=DiaryEntryResponse)
def save_page(day: date, payload: PageInput, db: Session = Depends(get_db)) -> DiaryEntryResponse:
    """日本時間の日付を使い、未来のページへの誤記を防ぐ。"""
    if day > datetime.now(ZoneInfo("Asia/Tokyo")).date():
        raise HTTPException(422, "未来の日付には保存できません。")
    try:
        return DiaryEntryResponse.model_validate(notebook.save_page(db, day, payload))
    except notebook.ChangedPage as exc:
        raise HTTPException(409, CONFLICT) from exc


@router.delete("/pages/{day}", status_code=204)
def erase_page(day: date, version: datetime, db: Session = Depends(get_db)) -> None:
    """確認時から変更のないページだけを削除する。"""
    result = db.execute(delete(DiaryEntry).where(
        DiaryEntry.user_id == DEFAULT_USER_ID, DiaryEntry.entry_date == day,
        DiaryEntry.updated_at == version,
    ))
    if not result.rowcount:
        db.rollback()
        raise HTTPException(409, CONFLICT)
    db.commit()


@router.post("/mentor", response_model=MentorResponse)
def ask_mentor(payload: MentorInput, db: Session = Depends(get_db)) -> MentorResponse:
    """参照する日記とその版を送信前に確認する。"""
    try:
        return mentor.answer(db, payload)
    except notebook.ChangedPage as exc:
        raise HTTPException(409, CONFLICT) from exc
    except ConsultRateLimitError as exc:
        raise HTTPException(429, "Gemini の利用上限に達しました。時間をおいてお試しください。") from exc
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
