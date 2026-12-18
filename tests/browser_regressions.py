"""競合・下書き・日付境界・旧記録・バックアップ・外部サービスの画面検証。"""

from __future__ import annotations

import json
import shutil

from browser_smoke import (
    PW,
    authenticate,
    check_layout,
    click,
    day,
    save,
    tab,
    test_app,
)
from playwright.sync_api import Browser, Route, expect, sync_playwright


def sample_layout(browser: Browser) -> None:
    with test_app("static") as url:
        page = browser.new_page(locale="ja-JP", viewport={"width": 390, "height": 844})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url)
        page.click("#guest")
        tab(page, "review")
        click(page, "example")
        for metric in ("sleep", "pressure", "delta", "weather"):
            page.click(f'#modal [data-metric="{metric}"]')
            expect(page.locator("#modal .chartDay")).to_have_count(7)
            page.screenshot(path=PW / f"example-{metric}.png")
            page.locator("#modal .chartDay").last.click()
            expect(page.locator("#modal")).to_contain_text("よく眠れた")
            click(page, "example-back")
        click(page, "close")
        assert page.evaluate("Object.keys(localStorage).filter(k=>k.includes(':entry:')).length") == 0
        for width, height in (
            (320, 568),
            (345, 620),
            (360, 800),
            (375, 667),
            (390, 844),
            (430, 932),
            (600, 760),
            (768, 1024),
            (844, 390),
            (861, 650),
            (960, 720),
            (1024, 768),
            (1180, 820),
            (1280, 720),
            (1366, 768),
            (1440, 900),
            (1680, 960),
            (1920, 1080),
        ):
            page.set_viewport_size({"width": width, "height": height})
            geometry = []
            for name in ("home", "settings", "review", "mentor"):
                tab(page, name)
                check_layout(page, geometry, f"{width} {height} {name}")
                if name == "home" and height >= 568:
                    expect(page.locator("#save")).to_be_in_viewport()
                    assert page.locator("#weatherButton .conditions").evaluate(
                        "(e)=>e.scrollWidth<=e.clientWidth+1"
                    ), width
        assert not errors, errors
        page.close()
        print("PASS sample + 18 viewports", flush=True)


def multitab(browser: Browser) -> None:
    with test_app("static") as url:
        context = browser.new_context(locale="ja-JP")
        one, two = context.new_page(), context.new_page()
        one.goto(url)
        one.click("#guest")
        one.fill("#diary", "もとの記録")
        save(one)
        two.goto(url)
        two.click("#guest")
        expect(two.locator("#diary")).to_have_value("もとの記録")
        two.fill("#diary", "別タブの下書き")
        one.fill("#diary", "先に保存した記録")
        save(one)
        expect(two.locator("#diary")).to_have_value("別タブの下書き")
        click(two, "save")
        expect(two.locator("dialog")).to_contain_text("先に保存した記録")
        expect(two.locator("dialog")).to_contain_text("別タブの下書き")
        click(two, "use-current")
        expect(two.locator("#diary")).to_have_value("先に保存した記録")
        two.fill("#diary", "もう一度編集")
        tab(two, "review")
        two.locator(".chartDay").first.click()
        expect(two.locator("#modal")).to_contain_text("先に保存した記録")
        click(two, "close")
        expect(two.locator("#diary")).to_have_value("もう一度編集")
        one.fill("#diary", "競合テストの末尾")
        save(one)
        two.reload()
        expect(two.locator("#diary")).to_have_value("もう一度編集")
        click(two, "save")
        expect(two.locator("dialog")).to_contain_text("競合テストの末尾")
        click(two, "keep-draft")
        expect(two.locator("#saveStatus")).to_contain_text("保存済み")
        one.reload()
        expect(one.locator("#diary")).to_have_value("もう一度編集")
        context.close()
        print("PASS conflict + draft recovery across tabs", flush=True)


def time_and_backups(browser: Browser) -> None:
    with test_app("static") as url:
        page = browser.new_page(locale="ja-JP", viewport={"width": 320, "height": 620})
        page.clock.set_fixed_time("2026-12-31T14:59:00Z")
        page.goto(url)
        page.click("#guest")
        page.fill("#diary", "この記録は大晦日")
        page.select_option("#hours", "23")
        page.select_option("#minutes", "54")
        click(page, "sleep-plus")
        expect(page.locator("#hours")).to_have_value("24")
        expect(page.locator("#minutes")).to_have_value("0")
        expect(page.locator("#minutes")).to_be_disabled()
        click(page, "sleep-minus")
        expect(page.locator("#minutes")).to_have_value("45")
        page.select_option("#hours", "6")
        page.clock.set_fixed_time("2026-12-31T15:01:00Z")
        page.evaluate("window.dispatchEvent(new Event('focus'))")
        save(page)
        click(page, "next-day")
        expect(page.locator("#diary")).to_have_value("")
        click(page, "repeat-sleep")
        expect(page.locator("#hours")).to_have_value("6")
        expect(page.locator("#minutes")).to_have_value("45")
        check_layout(page, [], "new year")
        page.fill("#diary", "元日の朝")
        page.click('[data-mood="10"]')
        page.click('[data-mood="10"]')
        expect(page.locator('[data-mood][aria-pressed="true"]')).to_have_count(0)
        page.locator('[data-mood="6"]').press("ArrowRight")
        expect(page.locator('[data-mood="7"]')).to_have_attribute("aria-pressed", "true")
        save(page)
        tab(page, "settings")
        with page.expect_download() as download:
            click(page, "backup")
        path = PW / "sample-backup.json"
        download.value.save_as(path)
        raw = json.loads(path.read_text())
        assert raw["entries"][0]["entry_date"] == "2027-01-01"
        assert raw["entries"][1]["diary_text"] == "この記録は大晦日"
        with page.expect_download() as export:
            click(page, "csv")
        assert "元日の朝" in export.value.path().read_text()
        page.set_input_files("#backupFile", path)
        expect(page.locator("#confirmImport")).to_be_disabled()
        click(page, "close")
        page.close()
        new = browser.new_page(locale="ja-JP")
        new.clock.set_fixed_time("2026-12-31T15:01:00Z")
        new.goto(url)
        new.click("#guest")
        tab(new, "settings")
        new.set_input_files("#backupFile", path)
        new.click("#confirmImport")
        tab(new, "home")
        expect(new.locator("#diary")).to_have_value("元日の朝")
        click(new, "prev-day")
        expect(new.locator("#diary")).to_have_value("この記録は大晦日")
        new.close()
        print("PASS date rollover + times + backups", flush=True)


def task_flow(browser: Browser, mode: str) -> None:
    """用件は日記と独立し、日付をまたいでも完了状態を維持する。"""
    with test_app(mode) as url:
        page = browser.new_page(locale="ja-JP", viewport={"width": 320, "height": 568})
        page.set_default_timeout(7000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        if mode == "static":
            page.click("#guest")
        if mode == "server":
            authenticate(page)
        click(page, "prev-day")
        page.fill("#diary", "朝は曇っていた。\n買い物に行った。\n夕方は晴れた。")
        page.select_option("#hours", "7")
        page.select_option("#minutes", "21")
        save(page)
        click(page, "tasks")
        page.fill("#taskForm input", "読みかけの本を返す")
        page.click("#taskForm .primary")
        expect(page.locator(".taskCheck")).to_contain_text("本を返す")
        click(page, "close")
        click(page, "next-day")
        expect(page.locator("#taskButton")).to_contain_text("1")
        check_layout(page, [], "task counter and previous day")
        page.screenshot(path=PW / f"{mode}-task-day.png")
        click(page, "previous-note")
        expect(page.locator("#modal")).to_contain_text("朝は曇っていた。")
        expect(page.locator("#modal")).to_contain_text("夕方は晴れた。")
        click(page, "close")
        click(page, "tasks")
        expect(page.locator(".taskCheck")).to_contain_text("持ち越し")
        page.click('[data-action="edit"]')
        page.fill("#taskForm input", "本を返しに行く")
        page.click("#taskForm .primary")
        expect(page.locator(".taskCheck")).to_contain_text("本を返しに行く")
        page.click(".taskCheck")
        expect(page.locator(".taskCheck")).to_have_count(0)
        click(page, "close")
        page.reload()
        expect(page.locator("#diary")).to_have_value("")
        click(page, "prev-day")
        click(page, "tasks")
        expect(page.locator(".taskCheck")).to_have_attribute("aria-pressed", "true")
        page.click('[data-action="edit"]')
        page.click('[data-action="delete"]')
        page.click('[data-action="confirm"]')
        expect(page.locator(".taskCheck")).to_have_count(0)
        click(page, "close")
        expect(page.locator("#diary")).to_have_value("朝は曇っていた。\n買い物に行った。\n夕方は晴れた。")
        assert not errors, errors
        print("PASS task flow", mode, flush=True)
        page.close()


def delayed_requests(browser: Browser) -> None:
    """保存中の追記、サーバー停止時の救出、削除中の書き直しを確認する。"""
    with test_app("server") as url:
        page = browser.new_page(locale="ja-JP", viewport={"width": 375, "height": 667})
        page.set_default_timeout(6500)
        pending = []
        path = "**/notebook/pages/*"
        page.goto(url)
        authenticate(page)
        headers = {
            "X-Notebook": page.request.get(url + "auth/me", headers={"X-Notebook": "open"}).json()[
                "binding"
            ]
        }
        page.fill("#diary", "今日の記録")
        save(page)
        click(page, "prev-day")
        page.route(path, lambda route: pending.append(route))
        page.fill("#diary", "昨日の朝")
        with page.expect_request(path):
            click(page, "save")
        expect(page.locator("#save")).to_be_disabled()
        page.fill("#diary", "昨日の朝と、保存を待つ間の追記")
        click(page, "next-day")
        assert pending[0].request.post_data_json["diary_text"] == "昨日の朝"
        with page.expect_response(path):
            pending.pop().continue_()
        page.unroute(path)
        expect(page.locator("#diary")).to_have_value("今日の記録")
        click(page, "prev-day")
        expect(page.locator("#save")).to_be_enabled()
        expect(page.locator("#saveStatus")).to_contain_text("下書き")
        saved = {
            r["entry_date"]: r["diary_text"]
            for r in page.request.get(url + "entries", headers=headers).json()
        }
        assert saved == {day(0): "今日の記録", day(1): "昨日の朝"}
        page.route("**/entries", lambda route: route.abort())
        page.reload()
        expect(page.locator("main")).to_contain_text("記録を読み込めませんでした")
        page.click("main [data-cmd=drafts]")
        page.click("#results .listRow")
        expect(page.locator(".extract")).to_contain_text("保存を待つ間の追記")
        with page.expect_download() as download:
            page.click("#saveDraftFile")
        assert "保存を待つ間の追記" in download.value.path().read_text()
        click(page, "close")
        page.unroute("**/entries")
        click(page, "retry-load")
        expect(page.locator("#diary")).to_have_value("昨日の朝と、保存を待つ間の追記")
        save(page)
        page.route(path, lambda route: pending.append(route))
        click(page, "page-options")
        click(page, "delete")
        with page.expect_request(path):
            page.click("#confirmErase")
        page.keyboard.press("Escape")
        page.fill("#diary", "新しく書き直した本文")
        with page.expect_response(path):
            pending.pop().continue_()
        page.unroute(path)
        expect(page.locator("#toast")).to_contain_text("削除しました")
        page.reload()
        expect(page.locator("#diary")).to_have_value("新しく書き直した本文")
        save(page)
        page.close()
        print("PASS in-flight edits, offline draft rescue and delayed deletion", flush=True)


def mocked_services(browser: Browser) -> None:
    with test_app("server") as url:
        page = browser.new_page(locale="ja-JP", viewport={"width": 390, "height": 844})
        page.set_default_timeout(7500)
        page.goto(url)
        authenticate(page)
        headers = {
            "X-Notebook": page.request.get(url + "auth/me", headers={"X-Notebook": "open"}).json()[
                "binding"
            ]
        }
        api = page.request
        response = api.post(
            url + "entries",
            headers=headers,
            data={
                "entry_date": day(1),
                "diary_text": "昨日だけの秘密",
                "mood_score": -1,
                "mood_label": "本人の記録",
                "defer_analysis": True,
                "ai_summary": "昨日の要約",
            },
        )
        assert response.ok
        old = response.json()
        page.route("**/notebook/services", lambda r: r.fulfill(json={"gemini": True, "weather": True}))
        page.route(
            "**/settings/weather",
            lambda r: r.fulfill(
                json={
                    "weather": "晴れ",
                    "pressure_hpa": 1013,
                    "observed_at": day(0) + "T09:30:00+09:00",
                    "location_name": "京都",
                    "pressure_site": "35,135",
                }
            ),
        )
        page.goto(url)
        click(page, "weather")
        # 前日の観測値や通信中に変更された値が勝手に入り込まない。
        page.route(
            "**/settings/weather",
            lambda route: route.fulfill(
                json={"observed_at": day(1) + "T23:50:00+09:00", "weather": "雪", "pressure_hpa": 997}
            ),
            times=1,
        )
        page.click("#fetchWeather")
        expect(page.locator("#weatherMsg")).to_contain_text("反映しませんでした")
        expect(page.locator("input[name=pressure]")).to_have_value("")
        pending = []
        page.route("**/settings/weather", lambda route: pending.append(route), times=1)
        with page.expect_request("**/settings/weather"):
            page.click("#fetchWeather")
        page.fill("input[name=pressure]", "1009")
        pending.pop().fulfill(
            json={"observed_at": day(0) + "T09:00:00+09:00", "weather": "雨", "pressure_hpa": 998}
        )
        expect(page.locator("#weatherMsg")).to_contain_text("手入力")
        expect(page.locator("input[name=pressure]")).to_have_value("1009")
        page.click("#fetchWeather")
        expect(page.locator("#weatherMsg")).to_contain_text("09:30")
        page.click("#weatherForm .primary")
        page.fill("#diary", "木陰を歩いた。夕方にほっとした。")
        page.click('[data-mood="8"]')
        save(page)
        click(page, "prev-day")
        expect(page.locator('[data-mood][aria-pressed="true"]')).to_have_count(0)
        click(page, "page-options")
        expect(page.locator("dialog")).to_contain_text("旧尺度")
        click(page, "close")
        page.select_option("#hours", "6")
        save(page)
        old_after = api.get(url + f"entries/{old['id']}", headers=headers).json()
        assert (
            old_after["mood_score"] == -1
            and old_after["self_mood"] is None
            and old_after["ai_summary"] == "昨日の要約"
        )
        tab(page, "review")
        expect(page.locator(".totals")).to_contain_text("8")
        page.click('[data-metric="pressure"]')
        click(page, "to-mentor")
        click(page, "choose-sources")
        page.check(f'input[name="picked"][value="{day(0)}"]')
        click(page, "set-choices")
        sent = []

        def mentor(route: Route) -> None:
            sent.append(route.request.post_data_json)
            route.fulfill(
                json={
                    "points": [
                        {"day": day(1), "quote": "昨日だけの秘密", "note": "表示してはいけない"},
                        {"day": day(0), "quote": "実在しない文章", "note": "表示してはいけない"},
                        {
                            "day": day(0),
                            "quote": "木陰を歩いた。",
                            "note": "木陰を歩いたことを書いています。",
                        },
                    ]
                }
            )

        page.route("**/notebook/mentor", mentor)
        page.fill("#question", "何をした？")
        click(page, "ask")
        expect(page.locator(".citation")).to_have_count(1)
        expect(page.locator(".answer")).not_to_contain_text("表示してはいけない")
        assert len(sent[0]["sources"]) == 1 and sent[0]["sources"][0]["id"] != old["id"]
        assert sent[0]["metric"] == "pressure"
        page.click(".citation [data-cmd=open-day]")
        expect(page.locator("#diary")).to_have_value("木陰を歩いた。夕方にほっとした。")
        click(page, "return")
        click(page, "choose-sources")
        click(page, "choose-all")
        click(page, "set-choices")
        expect(page.locator(".answer")).to_have_count(0)
        page.close()
        print("PASS old rows + simulated services + false citation rejection", flush=True)


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=shutil.which("chromium"))
        try:
            delayed_requests(browser)
            task_flow(browser, "static")
            task_flow(browser, "server")
            sample_layout(browser)
            multitab(browser)
            time_and_backups(browser)
            mocked_services(browser)
        finally:
            browser.close()
