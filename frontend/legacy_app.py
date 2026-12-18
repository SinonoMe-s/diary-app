"""日記帳のナビゲーション。"""

from pathlib import Path

import streamlit as st

from screens import ai_consult, diary, home, review, settings

st.set_page_config(page_title="日々のノート", layout="wide")


def render_tabs() -> None:
    """紙面の上端に手帳のタブを表示する。"""
    with st.container(key="notebook_nav"):
        st.page_link(page_home, label="ホーム")
        st.page_link(page_review, label="振り返る")
        st.page_link(page_mentor, label="メンター")
        st.page_link(page_settings, label="設定", icon=":material/settings:")


def render_diary() -> None:
    """共通の紙面に日記を表示する。"""
    diary.render(day, entries)


page_diary = st.Page(render_diary, title="日記を書く", url_path="diary")
page_review = st.Page(review.render, title="振り返る", url_path="review")
page_mentor = st.Page(ai_consult.render, title="メンター", url_path="ai-consult")
page_settings = st.Page(settings.render, title="設定", url_path="settings")
page_home = st.Page(render_diary, title="ホーム", default=True)
navigation = st.navigation(
    [page_home, page_review, page_mentor, page_diary, page_settings], position="hidden"
)
if navigation.url_path == page_home.url_path:
    home.home_greeting(refresh=st.session_state.get("previous_page") != navigation.url_path)
st.session_state.previous_page = navigation.url_path

st.html(f"<style>{Path(__file__).with_name('notebook.css').read_text()}</style>")
day = home.today()
entries = diary.load_notebook_entries(day)
index_entries = (entries or [])[:8]


def open_diary() -> None:
    st.switch_page(page_home)


go_to_diary = None if navigation.url_path in {page_home.url_path, page_diary.url_path} else open_diary
with st.container(key="notebook_book"):
    diary.render_date_index(index_entries, day, go_to_diary)
    with st.container(key="notebook_page"):
        render_tabs()
        diary.render_date_index(index_entries, day, go_to_diary, mobile=True)
        navigation.run()
