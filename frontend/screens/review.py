"""日付から読む振り返りと期間別の傾向。"""

from datetime import timedelta

import requests
import streamlit as st

from api_client import analyze_entry, list_entries
from screens import trends
from screens.home import today


def render() -> None:
    """日記と統計を切り替える。"""
    st.title("振り返る")
    days = st.radio("期間（日）", [7, 30, 90], index=1, horizontal=True)
    try:
        entries = list_entries(today() - timedelta(days=days - 1), today())
    except requests.RequestException:
        st.error("日記を読み込めませんでした。")
        return
    diary_tab, stats_tab = st.tabs(["日記", "傾向"])
    with diary_tab:
        if not entries:
            st.info("この期間の日記はまだありません。")
        for entry in entries:
            with st.expander(entry["entry_date"]):
                st.text(entry["diary_text"])
                if entry["ai_summary"]:
                    st.write(entry["ai_summary"])
                elif st.button("一日のまとめを作る", key=f'analysis_{entry["id"]}'):
                    try:
                        with st.spinner("日記をまとめています…"):
                            analyze_entry(entry["id"])
                    except requests.RequestException:
                        st.error("まとめを作成できませんでした。")
                    else:
                        st.rerun()
    with stats_tab:
        trends.render_entries(entries)
