"""用件の入出力。"""

from datetime import date

from pydantic import BaseModel, ConfigDict, Field


class TaskData(BaseModel):
    """新規は版番号0、更新は読み取り時の版番号を必須にする。"""

    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True, extra="forbid")
    day: date
    title: str = Field(min_length=1, max_length=200)
    done: bool
    version: int = Field(ge=0)


class TaskOut(TaskData):
    """確定した用件と版番号。"""

    id: str
