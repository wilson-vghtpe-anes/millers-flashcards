# -*- coding: utf-8 -*-
"""
把 icon.svg 變成 PWA 要用的各尺寸圖示，輸出到 docs/assets/icons/。

依賴 flat-icon skill 的 svg2png（無頭 Chrome）把 SVG 畫成 1024px 母圖，
再用 Pillow 縮出各尺寸。執行：python make_icons.py
"""

from __future__ import annotations

import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent
SVG = ROOT / "icon.svg"
OUT_DIR = ROOT / "docs" / "assets" / "icons"
SVG2PNG = Path.home() / ".claude" / "skills" / "flat-icon" / "scripts" / "svg2png.py"

BACKGROUND = (40, 45, 72)       # #282D48，深藍讓白卡與紅波形都跳出來
MASTER = 1024

# (檔名, 邊長, 內容佔比)
#   maskable 要留安全區：Android 會用圓形或圓角方形去切，內容得縮在中間
VARIANTS = [
    ("icon-192.png", 192, 0.84),
    ("icon-512.png", 512, 0.84),
    ("icon-maskable-512.png", 512, 0.58),
    ("apple-touch-icon.png", 180, 0.84),
]


def render_master(tmp_dir: Path) -> Image.Image:
    if not SVG2PNG.is_file():
        sys.exit(f"找不到 svg2png.py：{SVG2PNG}")
    subprocess.run(
        [sys.executable, str(SVG2PNG), str(SVG), "--out", str(tmp_dir), "--size", str(MASTER)],
        check=True, capture_output=True,
    )
    master = tmp_dir / f"{SVG.stem}.png"
    if not master.is_file():
        sys.exit("SVG 轉檔失敗，沒有產生 PNG")
    return Image.open(master).convert("RGBA")


def compose(master: Image.Image, size: int, content_ratio: float) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (*BACKGROUND, 255))

    # 先裁掉母圖四周的透明邊，才算得準內容實際佔多大
    bbox = master.getbbox() or (0, 0, master.width, master.height)
    content = master.crop(bbox)

    target = round(size * content_ratio)
    scale = target / max(content.width, content.height)
    content = content.resize(
        (max(1, round(content.width * scale)), max(1, round(content.height * scale))),
        Image.LANCZOS,
    )

    canvas.alpha_composite(
        content,
        ((size - content.width) // 2, (size - content.height) // 2),
    )
    return canvas.convert("RGB")


def main() -> int:
    if not SVG.is_file():
        sys.exit(f"找不到 {SVG}")
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmp:
        master = render_master(Path(tmp))
        for name, size, ratio in VARIANTS:
            compose(master, size, ratio).save(OUT_DIR / name, format="PNG", optimize=True)
            print(f"  {name}  {size}x{size}")

    print(f"\n圖示已輸出到 {OUT_DIR.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
