"""一日一ページの日記帳。"""

from datetime import date, datetime
from zoneinfo import ZoneInfo

import requests
import streamlit as st

from api_client import analyze_entry, create_entry, list_entries
from screens.home import current_weather, today

MOODS = {"とてもつらい": -2, "ややつらい": -1, "ふつう": 0, "やや良い": 1, "とても良い": 2}


def render() -> None:
    """同日の記録を表示し、時刻付きで追記する。"""
    day = today()
    st.title("今日の記録")
    try:
        entries = list_entries(day, day)
    except requests.RequestException:
        st.error("今日の日記を読み込めませんでした。")
        return
    entry = entries[0] if entries else None
    weather = entry
    if not entry:
        try:
            weather = current_weather()
        except requests.RequestException:
            weather = None
    st.markdown(f'<div style="text-align:right">DATE　{day:%Y.%m.%d}</div>', unsafe_allow_html=True)
    if weather and weather.get("weather") and weather.get("pressure_hpa") is not None:
        st.caption(f'{weather["weather"]} · {weather["pressure_hpa"]:g} hPa')
    if entry:
        st.text(entry["diary_text"])
    if st.session_state.pop("diary_saved", False):
        st.success("日記を保存しました。")
    with st.form("write_diary", clear_on_submit=False):
        st.text_area("本文", height=180, key="diary_draft")
        with st.expander("今日の調子・睡眠"):
            st.radio("今日の調子", list(MOODS), index=None, horizontal=True, key="diary_mood")
            st.number_input("睡眠時間", min_value=0.0, max_value=24.0, value=None, step=0.5, key="diary_sleep")
        st.form_submit_button("保存", type="primary", on_click=_save, args=(day,))
    error = st.session_state.pop("diary_error", None)
    if error:
        st.error(error)
    if entry:
        if entry["ai_summary"]:
            st.subheader("一日のまとめ")
            st.write(entry["ai_summary"])
        if st.button("今日の記録をまとめる"):
            try:
                with st.spinner("一日の記録をまとめています…"):
                    analyze_entry(entry["id"])
            except requests.RequestException:
                st.error("まとめを作成できませんでした。")
            else:
                st.rerun()


def _save(day: date) -> None:
    """保存できた時だけ下書きを空にする。"""
    text = st.session_state.get("diary_draft", "").strip()
    if not text:
        st.session_state.diary_error = "本文を入力してください。"
        return
    when = datetime.now(ZoneInfo("Asia/Tokyo")).strftime("%H:%M")
    try:
        create_entry(
            f"{when}\n{text}",
            sleep_hours=st.session_state.get("diary_sleep"),
            entry_date=day,
            mood_score=MOODS.get(st.session_state.get("diary_mood")),
            defer_analysis=True,
        )
    except requests.RequestException:
        st.session_state.diary_error = "保存できませんでした。入力を残したので、再度お試しください。"
    else:
        st.session_state.diary_draft = ""
        st.session_state.diary_saved = True
