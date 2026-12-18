"""本人の手帳の用件。日記が空でも独立して使える。"""

from datetime import datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Path
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError

from app.constants import DEFAULT_USER_ID
from app.models.task import Task
from app.routers import DbSession
from app.schemas.task import TaskData, TaskOut

router = APIRouter(prefix="/notebook/tasks", tags=["tasks"])
TaskId = Annotated[str, Path(pattern=r"^[a-f0-9]{32}$")]
CONFLICT = "別の画面で用件が変更されています。最新の内容を読み直してください。"


@router.get("", response_model=list[TaskOut])
def get_tasks(db: DbSession) -> list[TaskOut]:
    """日付順の用件を取得する。"""
    rows = db.scalars(select(Task).where(Task.user_id == DEFAULT_USER_ID).order_by(Task.day.desc()))
    return [TaskOut.model_validate(row) for row in rows]


@router.put("/{task_id}", response_model=TaskOut)
def put_task(task_id: TaskId, payload: TaskData, db: DbSession) -> TaskOut:
    """新規作成、文言の編集、完了状態の切り替え。"""
    if payload.day > datetime.now(ZoneInfo("Asia/Tokyo")).date():
        raise HTTPException(422, "今日以前の日を選んでください。")
    if payload.version == 0:
        row = Task(
            id=task_id,
            user_id=DEFAULT_USER_ID,
            day=payload.day,
            title=payload.title,
            done=payload.done,
            version=1,
        )
        db.add(row)
    else:
        result = db.execute(
            update(Task)
            .where(
                Task.user_id == DEFAULT_USER_ID,
                Task.id == task_id,
                Task.version == payload.version,
                Task.day == payload.day,
            )
            .values(title=payload.title, done=payload.done, version=payload.version + 1)
        )
        if result.rowcount != 1:
            db.rollback()
            raise HTTPException(409, CONFLICT)
        row = db.get(Task, task_id)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, CONFLICT) from error
    db.refresh(row)
    return TaskOut.model_validate(row)


@router.delete("/{task_id}", status_code=204)
def delete_task(task_id: TaskId, version: int, db: DbSession) -> None:
    """版の一致した用件だけを削除する。"""
    result = db.execute(
        delete(Task).where(Task.user_id == DEFAULT_USER_ID, Task.id == task_id, Task.version == version)
    )
    if result.rowcount != 1:
        db.rollback()
        raise HTTPException(409, CONFLICT)
    db.commit()
