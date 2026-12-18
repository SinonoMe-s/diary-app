"""手帳の1ページと、利用者が明示したメンターの参照範囲。"""

from datetime import date, datetime
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator


class PageInput(BaseModel):
    """一つの保存操作でページを置き換える。空欄は null、0分は明示的な記録。"""

    model_config = ConfigDict(extra="forbid")
    expected_updated_at: datetime | None
    diary_text: str = Field(default="", max_length=200000)
    self_mood: int | None = Field(default=None, strict=True, ge=1, le=10)
    sleep_minutes: int | None = Field(default=None, strict=True, ge=0, le=1440)
    weather: str | None = Field(default=None, min_length=1, max_length=50)
    pressure_hpa: float | None = Field(default=None, ge=800, le=1100)
    location_name: str | None = Field(default=None, max_length=100)
    pressure_time: str | None = Field(default=None, pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    pressure_source: Literal["manual", "openweather"] | None = None
    pressure_site: str | None = Field(default=None, max_length=160)

    @model_validator(mode="after")
    def check_page(self) -> Self:
        """欠けている観測条件を推測で埋めない。"""
        if self.weather is not None:
            self.weather = self.weather.strip() or None
        if not self.diary_text.strip() and all(
            value is None for value in (self.self_mood, self.sleep_minutes, self.weather, self.pressure_hpa)
        ):
            raise ValueError("本文または記録を一つ入力してください。")
        if self.pressure_hpa is None:
            self.pressure_site = self.pressure_time = self.pressure_source = None
        elif self.pressure_source == "manual":
            self.pressure_site = (self.location_name or "").strip() or None
        return self


class Source(BaseModel):
    """画面で選択した日記の版を特定する。"""

    id: int
    updated_at: datetime


class MentorInput(BaseModel):
    """履歴や未選択の日記は暗黙には送らない。"""

    question: str = Field(min_length=1, max_length=1200)
    metric: Literal["sleep", "pressure", "delta", "weather"]
    sources: list[Source] = Field(min_length=1, max_length=90)


class CitedNote(BaseModel):
    """AIが言及した出来事に原文と日付を必須とする。"""

    day: date
    quote: str = Field(min_length=1, max_length=160)
    note: str = Field(min_length=1, max_length=450)


class MentorResponse(BaseModel):
    """出典を照合できたコメントだけを返す。"""

    points: list[CitedNote] = Field(max_length=4)
