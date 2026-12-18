"""SQLAlchemyのエンジン・セッション・Baseクラスを定義するモジュール。"""

from collections.abc import Generator

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.schema import CreateColumn

from app.config import get_settings

settings = get_settings()

# SQLiteはデフォルトで接続をスレッド間で共有できないため、FastAPI(複数リクエスト)から使う場合は無効化する
connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}

engine = create_engine(settings.database_url, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """全モデルの基底クラス。"""


def initialize_database(target: Engine) -> None:
    """既存の日記と旧尺度を保持し、新しい任意列だけを追加する。"""
    Base.metadata.create_all(bind=target)
    table = Base.metadata.tables["diary_entries"]
    with target.begin() as conn:
        existing = {col["name"] for col in inspect(conn).get_columns(table.name)}
        for name in ("self_mood", "pressure_time", "pressure_source", "pressure_site"):
            if name not in existing:
                column = CreateColumn(table.c[name]).compile(dialect=conn.dialect)
                conn.execute(text(f"ALTER TABLE diary_entries ADD COLUMN {column}"))


def get_db() -> Generator[Session, None, None]:
    """リクエストごとにDBセッションを提供し、処理後に必ずクローズする依存関係関数。"""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
