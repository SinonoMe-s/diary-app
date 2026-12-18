"""実ブラウザで暗号化同期とメール復旧を検証。メール配送だけをテスト用に差し替える。"""

import os
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

from browser_smoke import ROOT, click, save, tab
from playwright.sync_api import expect, sync_playwright

with tempfile.TemporaryDirectory() as tmp, socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    url = f"http://127.0.0.1:{port}/"
    code = Path(tmp) / "code"
    process = subprocess.Popen(
        [
            os.environ["BACKEND_PYTHON"],
            "-c",
            f"""
from pathlib import Path
import uvicorn
from app.main import app
from app.routers import mailbox
mailbox.enabled=lambda:True
mailbox.send=lambda email,code,purpose:Path("code").write_text(code)
uvicorn.run(app,host="127.0.0.1",port={port},log_level="warning")
""",
        ],
        cwd=tmp,
        env={
            **os.environ,
            "PYTHONPATH": str(ROOT / "backend"),
            "DATABASE_URL": "sqlite:///private.db",
        },
    )
    try:
        for _ in range(120):
            try:
                with urlopen(url + "health", timeout=1):
                    break
            except OSError:
                time.sleep(0.2)
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=shutil.which("chromium"))
            page = browser.new_page(viewport={"width": 375, "height": 667})
            page.set_default_timeout(10000)
            phrase = "a different long phrase!"
            text = "これは機密の記録です"
            outbound = []
            page.on("request", lambda req: outbound.append(req.post_data or ""))
            page.goto(url)
            page.click("#switchAuth")
            page.fill("[name=username]", "private_user")
            for field in ("password", "confirm"):
                page.fill(f"[name={field}]", "private-user-pass")
            page.check("[name=privateBook]")
            page.click("#credentials button")
            for field in ("phrase", "again"):
                page.fill(f"[name={field}]", phrase)
            page.click("#unlockBook button")
            page.fill("#diary", text)
            save(page)
            assert not page.evaluate("JSON.stringify(sessionStorage).includes('機密')")
            tab(page, "settings")
            click(page, "email-bind")
            page.fill("#verifyEmail [name=email]", "a@example.org")
            page.fill("#verifyEmail [name=password]", "private-user-pass")
            page.click("#verifyEmail button")
            expect(page.locator(".dialogError")).to_contain_text("送信しました")
            page.fill("#checkEmail input", code.read_text())
            page.click("#checkEmail button")
            expect(page.locator("main")).to_contain_text("確認済み")
            click(page, "logout")
            page.click("#forgot")
            page.click("summary:has-text('メールで再設定')")
            page.fill("[name=mailUser]", "private_user")
            page.fill("#mailReset [name=email]", "a@example.org")
            page.click("#mailReset button")
            expect(page.locator("#mailReset p")).to_contain_text("15分")
            page.fill("[name=code]", code.read_text())
            for field in ("password", "confirm"):
                page.fill(f"[name={field}]", "replacement-password")
            page.click("#credentials button")
            expect(page.locator("#forgot")).to_be_visible()
            page.fill("[name=username]", "private_user")
            page.fill("[name=password]", "replacement-password")
            page.click("#credentials button")
            page.fill("[name=phrase]", "wrong passphrase!")
            page.click("#unlockBook button")
            expect(page.locator("#unlockBook .danger")).to_contain_text("合言葉")
            page.fill("[name=phrase]", phrase)
            page.click("#unlockBook button")
            expect(page.locator("#diary")).to_have_value(text)
            page.reload()
            page.click("#ordinary")
            expect(page.locator("#diary")).to_have_value("")
            assert all(text not in r and phrase not in r for r in outbound)
            assert text.encode() not in (Path(tmp) / "private.db").read_bytes()
            browser.close()
            print("PASS email + reset + sealed book")
    finally:
        process.terminate()
        process.wait()
