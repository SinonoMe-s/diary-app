"""今日のノートと最近の記録への入口。"""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import requests
import streamlit as st

from api_client import get_current_weather, list_entries

PROMPTS = (
    "今日の調子はどう？",
    "今日、何か印象に残ったことはあった？",
    "ひとことで言うと、どんな一日だった？",
    "今日、少し気持ちが軽くなった瞬間はあった？",
)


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
    st.subheader("今日の問い")
    st.write(PROMPTS[day.toordinal() % len(PROMPTS)])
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
