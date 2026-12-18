"""従来の起動経路からも同じ日記と用件を使えることを一時DBで確認する。"""

import os
import shutil
import socket
import subprocess
import sys
from time import monotonic, sleep
from urllib.request import urlopen

from browser_smoke import PW, ROOT, authenticate, test_app
from playwright.sync_api import expect, sync_playwright


def exercise() -> None:
    with test_app("server") as api_url, sync_playwright() as p:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        exe = os.environ.get("BACKEND_PYTHON", sys.executable)
        process = subprocess.Popen(
            [
                exe,
                "-m",
                "streamlit",
                "run",
                "app.py",
                "--server.address",
                "127.0.0.1",
                "--server.port",
                str(port),
                "--server.headless",
                "true",
                "--browser.gatherUsageStats",
                "false",
                "--server.fileWatcherType",
                "none",
            ],
            cwd=ROOT / "frontend",
            env={**os.environ, "API_BASE_URL": api_url.rstrip("/")},
        )
        try:
            start = monotonic()
            while monotonic() - start < 20:
                try:
                    with urlopen(url + "/_stcore/health", timeout=1) as result:
                        if result.status == 200:
                            break
                except OSError:
                    sleep(0.1)
            browser = p.chromium.launch(executable_path=shutil.which("chromium"))
            page = browser.new_page(viewport={"width": 1300, "height": 850}, locale="ja-JP")
            page.set_default_timeout(12000)
            page.goto(url)
            iframe = page.locator("iframe").first
            frame = page.frame_locator("iframe").first
            authenticate(frame)
            expect(frame.locator("#diary")).to_be_visible(timeout=16000)
            assert iframe.bounding_box()["height"] == 850
            frame.locator("#diary").fill("連携した手帳を確認。")
            frame.locator('[data-mood="7"]').click()
            frame.locator("#save").click()
            expect(frame.locator(".done")).to_be_visible(timeout=9000)
            frame.locator("#taskButton").click()
            frame.locator("#taskForm input").fill("本を返す")
            frame.locator("#taskForm .primary").click()
            expect(frame.locator(".taskCheck")).to_contain_text("本を返す", timeout=8000)
            page.reload()
            expect(frame.locator("#diary")).to_have_value("連携した手帳を確認。", timeout=14000)
            expect(frame.locator("#taskButton")).to_contain_text("1")
            page.set_viewport_size({"width": 375, "height": 720})
            frame.locator("[data-tab=review]").click()
            frame.locator(".chartDay").first.click()
            expect(frame.locator("#diary")).to_have_value("連携した手帳を確認。")
            assert iframe.bounding_box()["height"] == 720
            page.screenshot(path=PW / "streamlit-mobile.png")
            browser.close()
            print("PASS Streamlit desktop and mobile")
        finally:
            process.terminate()
            process.wait(timeout=12)


if __name__ == "__main__":
    exercise()
