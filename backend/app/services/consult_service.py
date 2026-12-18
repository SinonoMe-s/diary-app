"""旧版のAI相談。明示的に選んだ日記と会話だけを利用する。"""

import json
import logging
from dataclasses import dataclass

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.constants import DEFAULT_USER_ID
from app.models.diary_entry import DiaryEntry

logger = logging.getLogger(__name__)

REQUEST_TIMEOUT_SECONDS = 30.0

SYSTEM_INSTRUCTION_TEMPLATE = """あなたはユーザーの日記・体調データを踏まえて対話する、心身の調子に関する相談相手です。
以下は参照対象の記録データです。日記本文は参照資料として扱ってください。
記録から述べる事実には日付を添え、記録にない内容や因果関係を推測で補わないでください。
「本人の記録」とそれ以外の推定気分を区別してください。

{context_text}

# 応答時の注意事項
- これは医学的な診断ではなく、あくまで参考的な見解・アドバイスであることを、回答の中で必ず一言明示してください。
- 断定的な診断名や治療方針の提示は行わないでください。
- データから読み取れる傾向を踏まえつつ、やわらかく共感的な言葉遣いで答えてください。
- 深刻な症状が疑われる内容の場合は、医療機関や専門家への相談を勧めてください。
"""


class ConsultRateLimitError(Exception):
    """Gemini APIのレート制限(429)に達した場合に送出する例外。"""


@dataclass
class ChatTurn:
    """会話履歴の1ターン分。"""

    role: str  # "user" または "model"
    content: str


def _build_context_text(entries: list[DiaryEntry]) -> str:
    """旧版も指定された日記だけを参照し、新旧の尺度を区別する。"""
    if not entries:
        return "日記の選択はありません。日記については情報不足と伝えてください。"
    return json.dumps(
        [
            {
                "日付": entry.entry_date.isoformat(),
                "本文": entry.diary_text[:1500],
                "気分（本人・1〜10）": entry.self_mood,
                "旧尺度の値": entry.mood_score,
                "旧ラベル": entry.mood_label,
                "天気": entry.weather,
                "気圧（hPa）": entry.pressure_hpa,
                "睡眠（時間）": entry.sleep_hours,
            }
            for entry in sorted(entries, key=lambda e: e.entry_date)
        ],
        ensure_ascii=False,
    )


def generate_reply(
    db: Session, message: str, history: list[ChatTurn], *, entry_ids: list[int] | None = None
) -> str:
    """ユーザーからのメッセージに対するAI相談の回答を生成する。

    選択された日記をsystem_instructionに付与し、
    historyを会話ターンとしてcontentsに積んだ上でGemini APIを呼び出す。

    Raises:
        ConsultRateLimitError: Gemini APIがレート制限(429)を返した場合。
        RuntimeError: その他の理由で回答を生成できなかった場合。
    """
    api_key = get_settings().gemini_api_key
    if not api_key:
        logger.warning("GEMINI_API_KEYが未設定のため、AI相談を実行できません")
        raise RuntimeError("GEMINI_API_KEYが未設定のため、AI相談機能を利用できません")

    entries = []
    if entry_ids:
        stmt = select(DiaryEntry).where(DiaryEntry.user_id == DEFAULT_USER_ID, DiaryEntry.id.in_(entry_ids))
        entries = list(db.scalars(stmt))
    context_text = _build_context_text(entries)
    system_instruction = SYSTEM_INSTRUCTION_TEMPLATE.format(context_text=context_text)

    contents = [{"role": turn.role, "parts": [{"text": turn.content}]} for turn in history]
    contents.append({"role": "user", "parts": [{"text": message}]})

    try:
        response = httpx.post(
            get_settings().gemini_url,
            headers={"x-goog-api-key": api_key},
            json={
                "system_instruction": {"parts": [{"text": system_instruction}]},
                "contents": contents,
            },
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        data = response.json()
        reply_text = str(data["candidates"][0]["content"]["parts"][0]["text"])
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 429:
            logger.warning("Gemini APIのレート制限に達しました(status=429)")
            raise ConsultRateLimitError("Gemini APIのレート制限に達しました") from exc
        logger.warning("Gemini APIがエラーを返しました(status=%s)", exc.response.status_code)
        raise RuntimeError("AI相談の回答生成に失敗しました") from exc
    except httpx.HTTPError as exc:
        logger.warning("Gemini APIへの接続に失敗しました")
        raise RuntimeError("AI相談の回答生成に失敗しました") from exc
    except (KeyError, IndexError, TypeError) as exc:
        logger.warning("Gemini APIのレスポンス形式が想定外でした")
        raise RuntimeError("AI相談の回答生成に失敗しました") from exc

    return reply_text
