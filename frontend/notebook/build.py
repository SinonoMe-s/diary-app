"""標準ライブラリだけで配布用の単一HTMLを再生成する。"""

from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPTS = (
    "icons",
    "core",
    "storage",
    "calendar",
    "editor",
    "weather",
    "stats",
    "metric-plot",
    "review",
    "example",
    "mentor",
    "tasks",
    "settings",
    "vault",
    "privacy",
    "account",
    "app",
)
STYLES = ("book", "editor", "pages", "compact")


def build() -> str:
    """すべての素材をインラインにまとめる。"""
    html = (HERE / "template.html").read_text(encoding="utf-8")
    for tag, content in [
        ("style", "\n".join((HERE / f"{name}.css").read_text(encoding="utf-8") for name in STYLES)),
        ("landscape", (HERE / "landscape.svg").read_text(encoding="utf-8")),
        ("script", "\n".join((HERE / f"{name}.js").read_text(encoding="utf-8") for name in SCRIPTS)),
    ]:
        html = html.replace("<!-- " + tag + " -->", content.strip())
    return html


if __name__ == "__main__":
    (HERE.parents[1] / "index.html").write_text(build(), encoding="utf-8")
