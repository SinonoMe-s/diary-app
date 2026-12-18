"""同じ端末で利用者を切り替えても本文と下書きが混ざらないことを確認する。"""

import shutil
import sys

from browser_smoke import PW, authenticate, click, save, tab, test_app
from playwright.sync_api import expect, sync_playwright

mode = sys.argv[1] if len(sys.argv) > 1 else "server"
with test_app(mode) as url, sync_playwright() as p:
    browser = (
        p.firefox.launch()
        if mode == "file"
        else p.chromium.launch(executable_path=shutil.which("chromium"))
    )
    page = browser.new_context(viewport={"width": 390, "height": 844}).new_page()
    page.set_default_timeout(7000)
    page.goto(url)
    page.screenshot(path=PW / f"{mode}-login.png")
    authenticate(page, "writer_a")
    page.fill("#diary", "Aの記録")
    save(page)
    page.select_option("#hours", "0")
    page.click('[data-mood="8"]')
    save(page)
    click(page, "tasks")
    page.fill("#taskForm input", "Aの用件")
    page.click("#taskForm .primary")
    expect(page.locator(".taskCheck")).to_have_count(1)
    click(page, "close")
    page.fill("#diary", "Aの下書き")
    tab(page, "settings")
    click(page, "logout")
    click(page, "end-session")
    authenticate(page, "writer_b")
    expect(page.locator("#diary")).to_have_value("")
    expect(page.locator("#hours")).to_have_value("")
    click(page, "tasks")
    expect(page.locator(".taskCheck")).to_have_count(0)
    click(page, "close")
    page.fill("#diary", "Bの記録")
    save(page)
    tab(page, "settings")
    click(page, "logout")
    page.set_viewport_size({"width": 1366, "height": 768})
    authenticate(page, "writer_a", False)
    expect(page.locator("#diary")).to_have_value("Aの記録")
    expect(page.locator("#hours")).to_have_value("0")
    expect(page.locator("#taskButton")).to_contain_text("1")
    tab(page, "review")
    page.locator(".chartDay").first.click()
    expect(page.locator("#diary")).to_have_value("Aの記録")
    assert not page.evaluate("Object.values(localStorage).some(v=>v.includes('Aの')||v.includes('Bの'))")
    if mode == "server":
        second = page.context.new_page()
        second.goto(url)
        expect(second.locator("#diary")).to_have_value("Aの記録")
        assert not page.evaluate("sessionStorage.getItem('hibi.auth.v1')")
        assert any(
            c["httpOnly"] and c["expires"] > 0 for c in page.context.cookies() if c["name"] == "hibi_login"
        )
    tab(page, "settings")
    click(page, "recovery")
    page.fill("#issueCode input", "testing12345")
    page.click("#issueCode button")
    code = page.inner_text("#issuedCode")
    click(page, "close")
    click(page, "logout-all" if mode == "server" else "logout")
    if mode == "server":
        expect(second.locator("#credentials")).to_be_visible()
        second.close()
    page.click("#forgot")
    page.fill("[name=username]", "writer_a")
    page.fill("[name=code]", code)
    for field in ("password", "confirm"):
        page.fill(f"[name={field}]", "changed12345")
    page.click("#credentials button")
    expect(page.locator("#forgot")).to_be_visible(timeout=15000)
    page.fill("[name=username]", "writer_a")
    page.fill("[name=password]", "changed12345")
    page.click("#credentials button")
    expect(page.locator("#diary")).to_have_value("Aの記録")
    expect(page.locator("#taskButton")).to_contain_text("1")
    browser.close()
    print("PASS same browser login, logout, user switching, drafts and re-login")
