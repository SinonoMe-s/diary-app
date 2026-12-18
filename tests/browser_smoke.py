"""実ブラウザでの往復確認。テスト専用の一時DBまたは単体ファイルを使う。"""

import argparse
import os
import re
import shutil
import socket
import subprocess
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic, sleep
from urllib.request import urlopen
from zoneinfo import ZoneInfo

from playwright.sync_api import Browser, Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
TODAY = datetime.now(ZoneInfo("Asia/Tokyo")).date()
PW = ROOT / ".work" / "checks"
PW.mkdir(parents=True, exist_ok=True)


@contextmanager
def test_app(mode: str) -> Iterator[str]:
    """実行ごとにテスト専用環境を作り、稼働中のアプリやDBを使わない。"""
    if mode == "file":
        yield (ROOT / "index.html").as_uri()
        return
    with TemporaryDirectory(dir=PW) as temp:
        if mode == "static":
            shutil.copy(ROOT / "index.html", temp)
            server = ThreadingHTTPServer(
                ("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=temp)
            )
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                yield f"http://127.0.0.1:{server.server_port}/"
            finally:
                server.shutdown()
                server.server_close()
            return
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        exe = os.environ.get("BACKEND_PYTHON", sys.executable)
        db_url = f"sqlite:///{temp}/test.db"
        env = {**os.environ, "DATABASE_URL": db_url, "GEMINI_API_KEY": "", "WEATHER_API_KEY": ""}
        server = subprocess.Popen(
            [
                exe,
                "-m",
                "uvicorn",
                "app.main:app",
                "--app-dir",
                str(ROOT / "backend"),
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--log-level",
                "warning",
            ],
            cwd=temp,
            env=env,
        )
        url = f"http://127.0.0.1:{port}/"
        try:
            start = monotonic()
            while monotonic() - start < 25:
                try:
                    with urlopen(url + "health", timeout=1) as result:
                        if result.status == 200:
                            break
                except OSError:
                    sleep(0.1)
            else:
                raise RuntimeError("テスト用サーバーの準備に失敗しました。")
            yield url
        finally:
            server.terminate()
            server.wait(timeout=10)


def day(ago: int) -> str:
    return (TODAY - timedelta(days=ago)).isoformat()


def click(page: Page, command: str) -> None:
    page.locator(f'[data-cmd="{command}"]:visible').first.click()


def tab(page: Page, name: str) -> None:
    page.locator(f'[data-tab="{name}"]').click()


def save(page: Page) -> None:
    page.locator("#save").click()
    expect(page.locator("#saveStatus .done")).to_be_visible()
    expect(page.locator("#save")).to_be_enabled()


def weather(page: Page, hpa: int, sky: str = "晴れ", hour: str = "09:10") -> None:
    click(page, "weather")
    page.select_option('select[name="weather"]', sky)
    page.fill('input[name="pressure"]', str(hpa))
    page.fill('input[name="site"]', "京都")
    page.fill('input[name="time"]', hour)
    page.click("#weatherForm .primary")


def check_layout(page: Page, geometry: list, where: str) -> None:
    expect(page.locator("nav")).to_be_visible()
    dimensions = page.evaluate("""() => ['#book','nav','nav button:last-child'].map(s=>{
      const r = document.querySelector(s).getBoundingClientRect();
      return [r.x,r.y,r.width,r.height].map(Math.round);
    })""")
    if not geometry:
        geometry.extend(dimensions)
    assert geometry == dimensions, (where, geometry, dimensions)
    extra = page.evaluate("""() => ['body','#book','.right','main','nav'].map(s=>{
      const e=document.querySelector(s);return [s,e.scrollWidth-e.clientWidth];
    }).filter(([s,x])=>x>1)""")
    assert not extra, (where, extra)
    assert page.evaluate("""() => Array.from(document.querySelectorAll('nav button')).every(b=>{
      const r=b.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && b.scrollWidth-b.clientWidth<=1
    })"""), where


def authenticate(page, name="writer", register=True):
    if register:
        page.locator("#switchAuth").click()
    page.locator("[name=username]").fill(name)
    page.locator("[name=password]").fill("testing12345")
    if register:
        page.locator("[name=confirm]").fill("testing12345")
    page.locator("#credentials button").click()
    expect(page.locator("#diary")).to_be_visible(timeout=12000)


def exercise(browser: Browser, mode: str, width: int, height: int) -> None:
    with test_app(mode) as url:
        page = browser.new_page(
            viewport={"width": width, "height": height},
            locale="ja-JP",
            timezone_id="Asia/Tokyo",
            has_touch=width <= 620,
        )
        page.set_default_timeout(4600)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "console",
            lambda msg: (
                errors.append(msg.text)
                if msg.type == "error" and "Failed to load resource" not in msg.text
                else None
            ),
        )
        prefix = PW / f"{mode}-{width}"

        def shot(name: str) -> None:
            page.screenshot(path=f"{prefix}-{name}.png", animations="disabled")

        geometry = []
        try:
            page.goto(url)
            if mode == "server":
                authenticate(page)
            else:
                page.click("#guest")
            expect(page.locator("#diary")).to_be_visible()
            check_layout(page, geometry, "home")
            assert (
                page.locator("#save").bounding_box()["y"] + page.locator("#save").bounding_box()["height"]
                <= height
            )
            shot("empty")
            tab(page, "review")
            expect(page.locator(".emptyReview")).to_be_visible()
            check_layout(page, geometry, "empty review")
            tab(page, "home")
            expect(page.locator("#hours")).to_have_value("")
            expect(page.locator("#minutes")).to_have_value("")
            page.select_option("#hours", "0")
            save(page)
            page.reload()
            expect(page.locator("#hours")).to_have_value("0")
            expect(page.locator("#minutes")).to_have_value("0")
            expect(page.locator("#diary")).to_have_value("")
            click(page, "sleep-clear")
            expect(page.locator("#hours")).to_have_value("")
            page.select_option("#hours", "7")
            page.select_option("#minutes", "50")
            click(page, "sleep-plus")
            expect(page.locator("#hours")).to_have_value("8")
            expect(page.locator("#minutes")).to_have_value("5")
            click(page, "sleep-minus")
            page.click('[data-mood="8"]')
            page.fill("#diary", "朝、鴨川沿いを散歩した。\n風は冷たかったけど、空がきれいだった。")
            weather(page, 1008)
            save(page)
            expect(page.locator("#weatherButton")).to_contain_text("1008")
            shot("home")
            click(page, "prev-day")
            expect(page.locator("#diary")).to_have_value("")
            page.fill("#diary", "午後、資料を出した。疲れたけれど、達成感がある。")
            page.click('[data-mood="6"]')
            page.select_option("#hours", "5")
            page.select_option("#minutes", "20")
            weather(page, 1016, "雨", "09:40")
            tab(page, "settings")
            check_layout(page, geometry, "settings")
            shot("settings")
            tab(page, "home")
            expect(page.locator("#diary")).to_have_value("午後、資料を出した。疲れたけれど、達成感がある。")
            click(page, "next-day")
            expect(page.locator("#diary")).to_have_value(
                "朝、鴨川沿いを散歩した。\n風は冷たかったけど、空がきれいだった。"
            )
            click(page, "calendar")
            prev = page.locator(f'#modalCalendar [data-day="{day(1)}"]')
            if not prev.count():
                page.click('#modal [data-cmd="prev-month"]')
            expect(prev).to_have_class(re.compile("drafted"))
            shot("calendar")
            prev.click()
            expect(page.locator("#hours")).to_have_value("5")
            page.reload()
            expect(page.locator("#diary")).to_have_value("午後、資料を出した。疲れたけれど、達成感がある。")
            save(page)
            page.select_option("#minutes", "35")
            save(page)
            click(page, "next-day")
            expect(page.locator("#minutes")).to_have_value("50")
            tab(page, "review")
            check_layout(page, geometry, "review")
            expect(page.locator(".chartDay")).to_have_count(2)
            page.click('[data-metric="delta"]')
            expect(page.locator(".chartDay .chartMetric").last).to_have_text("-8")
            shot("review")
            page.locator(".chartDay").first.click()
            expect(page.locator("#minutes")).to_have_value("35")
            click(page, "return")
            expect(page.locator('[data-metric="delta"]')).to_have_attribute("aria-pressed", "true")
            page.click('[data-metric="weather"]')
            expect(page.locator(".comparisons")).to_contain_text("雨")
            page.click('[data-metric="pressure"]')
            expect(page.locator(".chartDay .chartMetric").last).to_have_text("1008")
            page.click('[data-metric="sleep"]')
            page.click('[data-days="7"]')
            click(page, "to-mentor")
            check_layout(page, geometry, "mentor")
            expect(page.locator('[data-days="7"]')).to_have_attribute("aria-pressed", "true")
            expect(page.locator('[data-metric="sleep"]')).to_have_attribute("aria-pressed", "true")
            click(page, "choose-sources")
            page.check(f'input[name="picked"][value="{day(0)}"]')
            click(page, "set-choices")
            page.fill("#question", "資料")
            click(page, "ask")
            expect(page.locator(".answer")).to_contain_text("一致する箇所がありません")
            page.fill("#question", "散歩")
            click(page, "ask")
            expect(page.locator(".citation")).to_have_count(1)
            expect(page.locator(".answer blockquote")).to_contain_text("鴨川")
            shot("mentor")
            page.click(".citation [data-cmd=open-day]")
            expect(page.locator("#diary")).to_have_value(
                "朝、鴨川沿いを散歩した。\n風は冷たかったけど、空がきれいだった。"
            )
            click(page, "search")
            page.fill("#query", "達成感")
            expect(page.locator("#results .listRow")).to_have_count(1)
            page.click("#results .listRow")
            expect(page.locator("#minutes")).to_have_value("35")
            click(page, "focus")
            expect(page.locator("nav")).not_to_be_visible()
            page.keyboard.press("Escape")
            check_layout(page, geometry, "after focus")
            if mode == "server":
                # 別の通信が失敗しても本文を失わない。
                page.route("**/notebook/pages/*", lambda route: route.abort())
                page.fill("#diary", "保存が失敗しても残る文")
                click(page, "save")
                expect(page.locator("#saveError")).to_contain_text("保存できません")
                page.unroute("**/notebook/pages/*")
                page.reload()
                expect(page.locator("#diary")).to_have_value("保存が失敗しても残る文")
                save(page)
            assert not errors, errors
            print("PASS", mode, width, height, flush=True)
        except BaseException:
            shot("failure")
            print("FAIL", mode, width, height, errors, page.locator("body").inner_text()[-600:], flush=True)
            raise
        finally:
            page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["static", "server", "file"], default="static")
    parser.add_argument("--browser", choices=["firefox", "chromium"], default="chromium")
    parser.add_argument("--screens", nargs="+", default=["1440x900", "390x844", "320x568"])
    args = parser.parse_args()
    with sync_playwright() as p:
        executable = os.environ.get("CHROMIUM") or shutil.which("chromium")
        browser = (
            p.firefox.launch()
            if args.browser == "firefox"
            else p.chromium.launch(executable_path=executable)
        )
        try:
            for size in args.screens:
                exercise(browser, args.mode, *map(int, size.split("x")))
        finally:
            browser.close()
