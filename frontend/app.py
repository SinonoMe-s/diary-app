"""日記帳のナビゲーション。"""

import functools

import streamlit as st

from screens import ai_consult, diary, home, review, settings

st.set_page_config(page_title="日々のノート", layout="centered")

page_diary = st.Page(diary.render, title="日記を書く", url_path="diary")
page_review = st.Page(review.render, title="振り返る", url_path="review")
page_mentor = st.Page(ai_consult.render, title="メンター", url_path="ai-consult")
page_settings = st.Page(settings.render, title="設定", url_path="settings")
page_home = st.Page(
    functools.partial(home.render, diary_page=page_diary),
    title="ホーム",
    default=True,
)
navigation = st.navigation(
    [page_home, page_review, page_mentor, page_diary, page_settings], position="hidden"
)
with st.container(horizontal=True):
    st.page_link(page_home, label="ホーム")
    st.page_link(page_review, label="振り返る")
    st.page_link(page_mentor, label="メンター")
    st.page_link(page_settings, label="設定")
navigation.run()
