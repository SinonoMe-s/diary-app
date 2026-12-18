"""アプリケーション設定を管理するモジュール。

.env ファイルから環境変数を読み込み、型安全な設定オブジェクトとして提供する。
"""

import json
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    smtp_host: str | None = None
    smtp_port: int = 465
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str | None = None

    database_url: str = "sqlite:///./diary.db"
    google_client_id: str | None = None
    google_client_secret: str | None = None
    google_redirect_uri: str | None = None
    gemini_api_key: str | None = None
    gemini_model: str = Field("gemini-2.5-flash", pattern=r"^[a-zA-Z0-9._-]+$")
    weather_api_key: str | None = None
    home_location_name: str | None = None
    home_latitude: float | None = None
    home_longitude: float | None = None

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        env_ignore_empty=True,  # .envで未設定(空文字)の項目はNone扱いにする
    )

    @property
    def gemini_url(self) -> str:
        """モデル名だけを変更できるようにし、送信先は固定する。"""
        return (
            f"https://generativelanguage.googleapis.com/v1beta/models/{self.gemini_model}:generateContent"
        )


@lru_cache
def get_settings() -> Settings:
    """設定オブジェクトをキャッシュして返す。"""
    settings = Settings()
    path = Path("google-oauth.json")
    if not settings.google_client_id and not settings.google_client_secret and path.is_file():
        try:
            client = json.loads(path.read_text(encoding="utf-8"))["web"]
            redirects = client.get("redirect_uris", [])
            if not settings.google_redirect_uri and len(redirects) == 1:
                settings.google_redirect_uri = redirects[0]
            if settings.google_redirect_uri in redirects:
                settings.google_client_id = client["client_id"]
                settings.google_client_secret = client["client_secret"]
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            raise RuntimeError("google-oauth.json のウェブアプリ用設定を確認してください。") from None
    return settings
