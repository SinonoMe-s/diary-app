"""一日一ページの日記帳。"""

from collections.abc import Callable
from datetime import date, datetime, timedelta
from html import escape
from zoneinfo import ZoneInfo

import requests
import streamlit as st

from api_client import analyze_entry, create_entry, list_entries
from screens.home import current_weather, home_greeting, today

MOODS = {"とてもつらい": -2, "ややつらい": -1, "ふつう": 0, "やや良い": 1, "とても良い": 2}


WEEKDAYS = "月火水木金土日"


def render_date_index(
    entries: list[dict], day: date, open_diary: Callable[[], None] | None, *, mobile: bool = False
) -> None:
    """今日と最近の日記を開く。"""
    with st.container(key="notebook_mobile_index" if mobile else "notebook_index"):
        if mobile:
            with st.expander("日付を開く"):
                _date_buttons(entries, day, "mobile", open_diary)
        else:
            st.caption(f"{day.year}年 {day.month}月")
            st.html(f'<div class="notebook-day">{day.day}</div>')
            monday = day - timedelta(days=day.weekday())
            cells = []
            for offset, weekday in enumerate(WEEKDAYS):
                current = monday + timedelta(days=offset)
                selected = ' aria-current="date"' if current == day else ""
                cells.append(f"<span{selected}>{weekday}<br>{current.day}</span>")
            st.html(f'<div class="notebook-week" aria-label="今週">{"".join(cells)}</div>')
            st.markdown("**ノートからひとこと**")
            with st.container(key="notebook_desktop_greeting"):
                st.write(home_greeting())
            st.markdown("**最近の日記**")
            _date_buttons(entries, day, "desktop", open_diary)


def _date_buttons(
    entries: list[dict], day: date, scope: str, open_diary: Callable[[], None] | None
) -> None:
    """日付を選ぶとその日の日記を開く。"""
    dates = [day] + [
        date.fromisoformat(entry["entry_date"]) for entry in entries
        if entry["entry_date"] != day.isoformat()
    ]
    for option in dates:
        label = "今日の日記" if option == day else option.strftime("%m.%d")
        if st.button(label, key=f"{scope}-{option}"):
            st.session_state.notebook_date = option
            if open_diary is not None:
                open_diary()


def load_notebook_entries(day: date) -> list[dict] | None:
    """左ページの索引と選択中の日記に使う記録を取得する。"""
    selected = st.session_state.get("notebook_date", day)
    try:
        return list_entries(min(selected, day - timedelta(days=7)), day)
    except requests.RequestException:
        return None


def render(day: date, entries: list[dict] | None) -> None:
    """右ページに選択中の日記を表示する。"""
    if entries is None:
        st.error("日記を読み込めませんでした。")
        return
    selected = st.session_state.get("notebook_date", day)
    entry = next((item for item in entries if item["entry_date"] == selected.isoformat()), None)
    _render_page(selected, day, entry)


def _render_page(selected: date, today_date: date, entry: dict | None) -> None:
    """記録本文と、その日付に対応した操作を表示する。"""
    weather = entry
    if selected == today_date and not (weather and weather.get("weather")):
        try:
            weather = current_weather()
        except requests.RequestException:
            weather = None
    metadata = ""
    if weather and weather.get("weather") and weather.get("pressure_hpa") is not None:
        metadata = f'<br><small>{escape(weather["weather"])} · {weather["pressure_hpa"]:g} hPa</small>'
    st.html(f'<div class="notebook-date">DATE　{selected:%Y.%m.%d}{metadata}</div>')
    st.title("今日の日記" if selected == today_date else "日記")
    if selected == today_date:
        with st.container(key="notebook_mobile_index_prompt"):
            st.caption(home_greeting())
        if entry and entry["sleep_hours"] is not None:
            hours, minutes = divmod(round(entry["sleep_hours"] * 60), 60)
            st.caption(f"記録した睡眠　{hours}時間{minutes:02d}分")
    if entry:
        st.text(entry["diary_text"])
    if selected == today_date:
        _render_form(selected)
    if entry:
        _render_analysis(entry)


def _render_form(day: date) -> None:
    """今日の本文と任意のコンディションを保存する。"""
    if st.session_state.pop("diary_saved", False):
        st.success("日記を保存しました。")
    with st.form("write_diary", clear_on_submit=False, border=False):
        st.text_area(
            "本文",
            height=210,
            key="diary_draft",
            label_visibility="collapsed",
            placeholder="今日のことを書く",
        )
        st.pills(
            "今日の調子（任意）",
            list(MOODS),
            selection_mode="single",
            key="diary_mood",
        )
        st.caption("睡眠時間（任意）")
        hours, minutes = st.columns(2)
        with hours:
            st.selectbox("時間", range(25), index=None, placeholder="未入力", key="diary_sleep_hours")
        with minutes:
            st.selectbox("分", range(60), index=None, placeholder="未入力", key="diary_sleep_minutes")
        st.form_submit_button("保存", type="primary", on_click=_save, args=(day,))
    error = st.session_state.pop("diary_error", None)
    if error:
        st.error(error)


def _render_analysis(entry: dict) -> None:
    """保存済みの日記をまとめる。"""
    if entry["ai_summary"]:
        st.subheader("一日のまとめ")
        st.write(entry["ai_summary"])
    if st.button("一日の記録をまとめる"):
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
    hours = st.session_state.get("diary_sleep_hours")
    minutes = st.session_state.get("diary_sleep_minutes")
    sleep_hours = None
    if hours is not None or minutes is not None:
        sleep_hours = (hours or 0) + (minutes or 0) / 60
        if sleep_hours > 24:
            st.session_state.diary_error = "睡眠時間は24時間以内で入力してください。"
            return
    when = datetime.now(ZoneInfo("Asia/Tokyo")).strftime("%H:%M")
    try:
        create_entry(
            f"{when}\n{text}",
            sleep_hours=sleep_hours,
            entry_date=day,
            mood_score=MOODS.get(st.session_state.get("diary_mood")),
            defer_analysis=True,
        )
    except requests.RequestException:
        st.session_state.diary_error = "保存できませんでした。入力を残したので、再度お試しください。"
    else:
        st.session_state.diary_draft = ""
        st.session_state.diary_saved = True
