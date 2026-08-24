# -*- coding: utf-8 -*-
"""
從 flashcard_database/ 底下的 PPTX 抽出閃卡題庫。

規則：
  * 一個 .pptx 檔 = 一個題目類型（deck），名稱取自檔名
  * 一頁投影片 = 一張卡
      - 答案 = 該頁的標題
      - 題目 = 該頁的圖片（以及標題以外的文字）
  * 沒有標題、或沒有任何圖片/內文的頁面會被跳過

輸出：
  docs/data/cards.json   題庫
  docs/assets/img/*.png  由 PPTX 抽出的圖片（以內容雜湊命名，自動去重）
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

ROOT = Path(__file__).resolve().parent
DB_DIR = ROOT / "flashcard_database"
WEB_DIR = ROOT / "docs"
IMG_DIR = WEB_DIR / "assets" / "img"
DATA_FILE = WEB_DIR / "data" / "cards.json"

MAX_IMAGE_WIDTH = 1600          # 超過就縮圖，避免網站太肥
WEB_SAFE = {"png", "jpg", "jpeg", "gif", "webp"}

VERTICAL_TAB = "\x0b"           # PPT 用它表示段落內的軟換行


# ---------------------------------------------------------------- 工具函式

def clean_text(raw: str) -> str:
    """把 PPT 的軟換行統一成 \\n，並清掉多餘空白。"""
    if not raw:
        return ""
    text = raw.replace(VERTICAL_TAB, "\n").replace("\r\n", "\n").replace("\r", "\n")
    text = unicodedata.normalize("NFC", text)
    lines = [re.sub(r"[ \t　]+", " ", ln).strip() for ln in text.split("\n")]
    return "\n".join(ln for ln in lines if ln).strip()


def join_wrapped_lines(lines: list[str]) -> list[str]:
    """把在括號中間被硬換行切斷的句子接回去。

    投影片為了排版常在一句話中間按 Shift+Enter，例如
    「Pulsus paradoxus (exaggerated decrease ... during spontaneous」＋「inspiration)」。
    只在括號還沒關上時才合併，避免把本來就該分行的條列黏在一起。
    """
    merged: list[str] = []
    for line in lines:
        if merged and merged[-1].count("(") > merged[-1].count(")"):
            merged[-1] = f"{merged[-1]} {line}"
        else:
            merged.append(line)
    return merged


def slugify(name: str) -> str:
    """檔名轉成安全的 id；中文等非 ASCII 檔名改用雜湊後綴以確保網址穩定。"""
    ascii_part = re.sub(r"[^A-Za-z0-9]+", "-", name).strip("-").lower()
    if len(ascii_part) >= 3:
        return ascii_part
    digest = hashlib.sha1(name.encode("utf-8")).hexdigest()[:10]
    return f"{ascii_part}-{digest}".strip("-") if ascii_part else f"deck-{digest}"


def pretty_deck_name(stem: str) -> str:
    """hemodynamic-monitor -> Hemodynamic Monitor；中文檔名原樣保留。"""
    if re.fullmatch(r"[A-Za-z0-9 _\-]+", stem):
        words = re.split(r"[-_\s]+", stem.strip())
        return " ".join(w[:1].upper() + w[1:] for w in words if w)
    return stem.strip()


def iter_shapes(shapes):
    """遞迴走訪所有圖形，展開群組。"""
    for shape in shapes:
        if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from iter_shapes(shape.shapes)
        else:
            yield shape


def shape_order_key(shape):
    """由上而下、由左而右，讓輸出順序符合視覺順序。"""
    return (shape.top or 0, shape.left or 0)


# ---------------------------------------------------------------- 圖片處理

def apply_crop(image_bytes: bytes, shape) -> bytes:
    """套用投影片上的裁切設定（PPT 只是遮住，原圖其實是完整的）。"""
    left, right = shape.crop_left or 0, shape.crop_right or 0
    top, bottom = shape.crop_top or 0, shape.crop_bottom or 0
    if not any((left, right, top, bottom)):
        return image_bytes

    from PIL import Image
    with Image.open(io.BytesIO(image_bytes)) as im:
        w, h = im.size
        box = (round(w * left), round(h * top),
               round(w * (1 - right)), round(h * (1 - bottom)))
        if box[2] - box[0] < 2 or box[3] - box[1] < 2:
            return image_bytes
        out = io.BytesIO()
        im.crop(box).save(out, format="PNG")
        return out.getvalue()


def normalize_image(image_bytes: bytes, ext: str) -> tuple[bytes, str]:
    """瀏覽器不認得的格式（EMF/WMF/TIFF…）轉成 PNG；過寬的圖縮小。"""
    ext = ext.lower().lstrip(".")
    needs_convert = ext not in WEB_SAFE

    from PIL import Image
    try:
        with Image.open(io.BytesIO(image_bytes)) as im:
            too_wide = im.width > MAX_IMAGE_WIDTH
            if not needs_convert and not too_wide:
                return image_bytes, ext
            if too_wide:
                height = max(1, round(im.height * MAX_IMAGE_WIDTH / im.width))
                im = im.resize((MAX_IMAGE_WIDTH, height), Image.LANCZOS)
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGBA")
            out = io.BytesIO()
            im.save(out, format="PNG")
            return out.getvalue(), "png"
    except Exception as exc:                                   # noqa: BLE001
        if needs_convert:
            raise RuntimeError(f"無法轉換 .{ext} 圖片：{exc}") from exc
        return image_bytes, ext


def save_image(image_bytes: bytes, ext: str, used: set[str]) -> dict:
    """存檔並回傳圖片資訊；內容相同的圖只會存一份。"""
    image_bytes, ext = normalize_image(image_bytes, ext)
    filename = f"{hashlib.sha1(image_bytes).hexdigest()[:16]}.{ext}"
    path = IMG_DIR / filename
    if not path.exists():
        path.write_bytes(image_bytes)
    used.add(filename)

    from PIL import Image
    try:
        with Image.open(io.BytesIO(image_bytes)) as im:
            width, height = im.size
    except Exception:                                          # noqa: BLE001
        width = height = 0
    return {"src": f"assets/img/{filename}", "w": width, "h": height}


# ---------------------------------------------------------------- 抽卡

def shape_image(shape):
    """回傳圖形內嵌的圖片物件，沒有就回 None（圖片版面配置也算）。"""
    if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
        return shape.image
    try:
        return shape.image
    except Exception:                                          # noqa: BLE001
        return None


def extract_slide(slide, used_images: set[str], warnings: list[str], where: str):
    shapes = sorted(iter_shapes(slide.shapes), key=shape_order_key)

    title_shape = slide.shapes.title
    answer = clean_text(title_shape.text_frame.text) if title_shape is not None else ""

    # 沒有標題版面配置時，退而求其次：拿最上面那個文字框當標題
    fallback_title = False
    if not answer:
        title_shape = None
        for shape in shapes:
            if shape.has_text_frame and clean_text(shape.text_frame.text):
                title_shape = shape
                answer = clean_text(shape.text_frame.text)
                fallback_title = True
                break

    if not answer:
        return None

    # python-pptx 每次走訪都會建新的 proxy 物件，只能靠 shape_id 認人
    title_id = title_shape.shape_id if title_shape is not None else None

    images, prompt_lines = [], []
    for shape in shapes:
        if title_id is not None and shape.shape_id == title_id:
            continue
        image = shape_image(shape)
        if image is not None:
            try:
                blob = apply_crop(image.blob, shape)
                images.append(save_image(blob, image.ext, used_images))
            except Exception as exc:                           # noqa: BLE001
                warnings.append(f"{where}：圖片抽取失敗（{exc}）")
        elif shape.has_text_frame:
            text = clean_text(shape.text_frame.text)
            if text:
                prompt_lines.append(text)

    if not images and not prompt_lines:
        return None

    note = ""
    if slide.has_notes_slide:
        note = clean_text(slide.notes_slide.notes_text_frame.text)

    answer_lines = join_wrapped_lines(answer.split("\n"))
    return {
        "answer": answer_lines[0],
        "answerDetail": "\n".join(answer_lines[1:]).strip(),
        "images": images,
        "prompt": "\n".join(prompt_lines).strip(),
        "note": note,
        "fallbackTitle": fallback_title,
    }


def build_deck(pptx_path: Path, used_images: set[str], warnings: list[str]) -> dict | None:
    presentation = Presentation(str(pptx_path))
    deck_id = slugify(pptx_path.stem)
    cards, skipped = [], []

    for index, slide in enumerate(presentation.slides, start=1):
        where = f"{pptx_path.name} 第 {index} 頁"
        card = extract_slide(slide, used_images, warnings, where)
        if card is None:
            skipped.append(index)
            continue
        if card.pop("fallbackTitle"):
            warnings.append(f"{where}：沒有標題版面配置，改用最上方的文字當答案")
        if card["answer"] and card["answer"].lower() in card["prompt"].lower():
            warnings.append(f"{where}：題目文字裡出現了答案「{card['answer']}」，"
                            f"翻面前就會被看到")
        card["id"] = f"{deck_id}#{index}"
        card["slide"] = index
        cards.append(card)

    if skipped:
        warnings.append(f"{pptx_path.name}：跳過沒有標題或沒有內容的第 "
                        f"{'、'.join(map(str, skipped))} 頁")
    if not cards:
        warnings.append(f"{pptx_path.name}：沒有抽出任何卡片")
        return None

    return {
        "id": deck_id,
        "name": pretty_deck_name(pptx_path.stem),
        "file": pptx_path.name,
        "cards": cards,
    }


def write_service_worker(used_images: set[str]) -> str:
    """依目前所有靜態檔算出版本號，產生離線用的 service worker。

    版本號是全部檔案內容的雜湊，所以改題庫或改程式碼都會讓瀏覽器換新快取。
    """
    template = ROOT / "sw.template.js"
    if not template.is_file():
        return ""

    shell = ["index.html", "app.js", "style.css", "manifest.webmanifest",
             "data/cards.js", "data/cards.json",
             "assets/icons/icon-192.png", "assets/icons/icon-512.png",
             "assets/icons/icon-maskable-512.png", "assets/icons/apple-touch-icon.png"]
    assets = ["./"] + [f"./{rel}" for rel in shell
                       if (WEB_DIR / rel).is_file()]
    assets += [f"./assets/img/{name}" for name in sorted(used_images)]

    digest = hashlib.sha1()
    for rel in assets[1:]:
        path = WEB_DIR / rel[2:]
        digest.update(rel.encode("utf-8"))
        digest.update(path.read_bytes())
    version = digest.hexdigest()[:12]

    source = (template.read_text(encoding="utf-8")
              .replace("__VERSION__", version)
              .replace("__ASSETS__", json.dumps(assets, ensure_ascii=False, indent=2)))
    (WEB_DIR / "sw.js").write_text(source, encoding="utf-8")
    return version


def prune_unused_images(used: set[str]) -> int:
    removed = 0
    for path in IMG_DIR.glob("*"):
        if path.is_file() and path.name not in used:
            path.unlink()
            removed += 1
    return removed


def main() -> int:
    if not DB_DIR.is_dir():
        print(f"找不到題庫資料夾：{DB_DIR}", file=sys.stderr)
        return 1

    IMG_DIR.mkdir(parents=True, exist_ok=True)
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)

    pptx_files = sorted(
        (p for p in DB_DIR.glob("*.pptx") if not p.name.startswith(("~$", "."))),
        key=lambda p: p.stem.lower(),
    )
    if not pptx_files:
        print(f"{DB_DIR} 裡沒有任何 .pptx 檔案", file=sys.stderr)
        return 1

    decks, warnings, used_images = [], [], set()
    seen_ids: dict[str, str] = {}

    for pptx_path in pptx_files:
        try:
            deck = build_deck(pptx_path, used_images, warnings)
        except Exception as exc:                               # noqa: BLE001
            warnings.append(f"{pptx_path.name}：讀取失敗，已跳過（{exc}）")
            continue
        if deck is None:
            continue
        if deck["id"] in seen_ids:                             # 不同檔名撞到同一個 id
            suffix = hashlib.sha1(deck["file"].encode("utf-8")).hexdigest()[:6]
            deck["id"] = f"{deck['id']}-{suffix}"
            for card in deck["cards"]:
                card["id"] = f"{deck['id']}#{card['slide']}"
        seen_ids[deck["id"]] = deck["file"]
        decks.append(deck)
        print(f"  {deck['file']}  ->  {len(deck['cards'])} 張卡")

    payload = {
        "generatedAt": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "decks": decks,
    }
    serialized = json.dumps(payload, ensure_ascii=False, indent=1)
    DATA_FILE.write_text(serialized, encoding="utf-8")
    # 同時輸出 JS 版：直接用瀏覽器開 index.html（file://）時 fetch 會被擋，改讀這個
    DATA_FILE.with_suffix(".js").write_text(
        f"window.FLASHCARD_DATA = {serialized};\n", encoding="utf-8"
    )

    removed = prune_unused_images(used_images)
    version = write_service_worker(used_images)
    total_cards = sum(len(d["cards"]) for d in decks)

    print()
    print(f"完成：{len(decks)} 個類型、{total_cards} 張卡、{len(used_images)} 張圖片"
          + (f"（清掉 {removed} 張沒用到的舊圖）" if removed else ""))
    if version:
        print(f"離線快取版本：{version}")
    if warnings:
        print("\n提醒：")
        for line in warnings:
            print(f"  - {line}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
