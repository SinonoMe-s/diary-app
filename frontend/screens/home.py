"""今日のノートと最近の記録への入口。"""

from datetime import date, datetime, timedelta
from random import choice
from zoneinfo import ZoneInfo

import requests
import streamlit as st

from api_client import get_current_weather, list_entries

PROMPTS = (
    "今日の調子はどう？",
    "今日、何か印象に残ったことはあった？",
    "ここまでの一日、ひとことで言うと？",
    "おかえり。今日もこのページで会えたね。",
    "ひと息つける場所があると、ちょっといいね。",
    "何も書かずに、ページを眺めるだけの日もある。",
    "今の気分にタイトルを付けるなら？",
    "ひとことだけの日も、ちゃんと一日分。",
    "誰かとの会話で、心に残った言葉はある？",
    "急がなくていいよ。ここは自分のペースで。",
    "覚えておきたいことが一つあるなら、何だろう？",
    "また来たね。少しのんびりしていって。",
)

TIME_PROMPTS = {
    "morning": (
        "おはよう。起きたとき、どんな感じだった？",
        "今日はどんなふうに過ごしたい？",
        "おはよう。まだ一日は始まったばかり。",
        "今朝、最初に頭に浮かんだことは何だった？",
    ),
    "daytime": (
        "ひと息つけた？　ここまでのことを少し残していく？",
        "今日の前半、思ったよりうまくいったことはあった？",
        "おつかれさま。ここでちょっと休憩。",
        "さっきの出来事、忘れないうちに書いておく？",
    ),
    "evening": (
        "おつかれさま。今日を一場面だけ残すなら、どこ？",
        "朝の自分と比べて、今はどんな感じ？",
        "おかえり。今日も一日、おつかれさま。",
        "夜のノートは、いつもより少し静か。",
    ),
}


def draw_greeting(previous: str | None, hour: int) -> str:
    """時間帯に合う候補を混ぜ、直前と異なる台詞を選ぶ。"""
    period = "morning" if 5 <= hour < 11 else "daytime" if 11 <= hour < 18 else "evening"
    return choice([line for line in (*PROMPTS, *TIME_PROMPTS[period]) if line != previous])


def home_greeting(*, refresh: bool = False) -> str:
    """ホームに入るたびに抽選し、同じ画面の再描画では保持する。"""
    previous = st.session_state.get("home_greeting")
    if refresh or previous is None:
        previous = draw_greeting(previous, datetime.now(ZoneInfo("Asia/Tokyo")).hour)
        st.session_state.home_greeting = previous
    return previous


def today() -> date:
    """日本時間で日付をそろえる。"""
    return datetime.now(ZoneInfo("Asia/Tokyo")).date()


@st.cache_data(ttl=600)
def current_weather() -> dict | None:
    """短時間の画面移動では同じ天気を使う。"""
    return get_current_weather()


def render(diary_page: st.Page) -> None:
    """ホームを表示する。"""
    day = today()
    st.title("日々のノート")
    st.caption(day.strftime("%Y.%m.%d"))
    try:
        entries = list_entries(day - timedelta(days=7), day)
    except requests.RequestException:
        st.error("日記を読み込めませんでした。")
        entries = []
    recorded = next((entry for entry in entries if entry["entry_date"] == day.isoformat()), None)
    st.page_link(diary_page, label="今日の日記に追記" if recorded else "今日の日記を書く")
    st.subheader("ノートからひとこと")
    st.write(home_greeting())
    try:
        weather = current_weather()
    except requests.RequestException:
        weather = None
    st.subheader("今日の見立て")
    if weather:
        st.write(f'{weather["weather"]} · {weather["pressure_hpa"]:g} hPa')
    if recorded and recorded["sleep_hours"] is not None:
        st.write(f'記録した睡眠は {recorded["sleep_hours"]:g} 時間です。')
    if not weather and not (recorded and recorded["sleep_hours"] is not None):
        st.caption("天気や睡眠の記録があると、ここに表示されます。")
    if entries:
        st.subheader("最近の日記")
        for entry in entries[:3]:
            with st.expander(entry["entry_date"]):
                st.text(entry["diary_text"])
