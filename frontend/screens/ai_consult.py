"""日記の参照範囲を選んで相談する。"""

from datetime import timedelta

import pandas as pd
import requests
import streamlit as st

from api_client import consult_ai, list_entries
from screens.home import today


def render() -> None:
    """メンターと参照資料を表示する。"""
    st.title("メンター")
    days = st.radio("参照期間（日）", [7, 30, 90], index=1, horizontal=True)
    try:
        entries = list_entries(today() - timedelta(days=days - 1), today())
    except requests.RequestException:
        st.error("参照する日記を読み込めませんでした。")
        return
    by_date = {entry["entry_date"]: entry for entry in entries}
    dates = st.multiselect("相談に共有する日記", list(by_date), default=list(by_date), key=f"mentor_days_{days}")
    selected = [by_date[day] for day in dates]
    st.caption("送信すると、選択した日記の抜粋と記録が Gemini に共有されます。")

    metric = st.radio("表示する比較", ["気圧", "睡眠時間"], horizontal=True)
    column = "pressure_hpa" if metric == "気圧" else "sleep_hours"
    chart_rows = [
        {"日付": entry["entry_date"], metric: entry[column], "気分": entry["mood_score"]}
        for entry in selected
        if entry["mood_label"] == "本人の記録"
        and entry[column] is not None
        and entry["mood_score"] is not None
    ]
    if chart_rows:
        with st.expander(f"参照データ · {metric}と気分（{len(chart_rows)}日）"):
            st.scatter_chart(pd.DataFrame(chart_rows), x=metric, y="気分")

    if selected:
        with st.expander("参照する日記"):
            for entry in selected:
                st.markdown(f'**{entry["entry_date"]}**')
                st.text(entry["diary_text"][:1500])

    scope = tuple(entry["id"] for entry in selected)
    if st.session_state.get("mentor_scope") != scope:
        st.session_state.mentor_scope = scope
        st.session_state.mentor_history = []
    history = st.session_state.mentor_history
    for turn in history:
        with st.chat_message("assistant" if turn["role"] == "model" else "user"):
            st.write(turn["content"])
    question = st.chat_input("例：気圧が下がった日は、日記に何を書いていた？")
    if not question:
        return
    with st.chat_message("user"):
        st.write(question)
    with st.chat_message("assistant"):
        try:
            with st.spinner("参照した記録を確認しています…"):
                reply = consult_ai(question, history, entry_ids=list(scope))
        except requests.RequestException:
            st.error("回答を取得できませんでした。少し待って再度お試しください。")
        else:
            st.write(reply)
            history.extend([
                {"role": "user", "content": question},
                {"role": "model", "content": reply},
            ])
