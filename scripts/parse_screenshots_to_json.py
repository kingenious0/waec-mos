#!/usr/bin/env python3
"""
parse_screenshots_to_json.py
============================

Reads the WAEC school-directory screenshots (one region per screenshot, each
showing a 3-column grid of school cards with Name / Category / Gender /
Location) and writes a region-grouped JSON file for the Admin "Import JSON"
uploader.

Output shape (region-grouped object):

    {
      "Ashanti": [
        { "name": "Osei Tutu Senior High, Akropong",
          "district": "Atwima Nwabiagya",
          "region": "Ashanti" },
        ...
      ],
      "Greater Accra": [ ... ]
    }

Category and Gender are stripped on purpose — they carry no centre meaning.
No school list is hardcoded anywhere: every row comes out of the screenshots.

Usage:
    python scripts/parse_screenshots_to_json.py
    python scripts/parse_screenshots_to_json.py --input data/school-screenshots \
        --output regions_schools.json --verbose

Requires:
    pip install pytesseract pillow
    + the Tesseract OCR engine (Windows: winget install UB-Mannheim.TesseractOCR)
"""

from __future__ import annotations

import argparse
import json
import os
import re
import statistics
import sys
from collections import OrderedDict
from pathlib import Path

try:
    import pytesseract
    from PIL import Image
except ImportError:  # pragma: no cover
    sys.exit(
        "Missing OCR libraries. Run:\n"
        "    pip install pytesseract pillow\n"
        "and install the Tesseract engine (Windows: winget install UB-Mannheim.TesseractOCR)"
    )

# The 16 regions of Ghana — used only to VALIDATE what the OCR read, never to
# invent a region for a card that did not name one.
GHANA_REGIONS = {
    "Ahafo",
    "Ashanti",
    "Bono",
    "Bono East",
    "Central",
    "Eastern",
    "Greater Accra",
    "North East",
    "Northern",
    "Oti",
    "Savannah",
    "Upper East",
    "Upper West",
    "Volta",
    "Western",
    "Western North",
}

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}

# Card field labels — tolerant of the odd OCR slip (missing space, case, 1/l mix).
RE_CATEGORY = re.compile(r"^\s*Cat\w*\s*[:.]\s*(?P<value>.*)$", re.IGNORECASE)
RE_GENDER = re.compile(r"^\s*Gen\w*\s*[:.]\s*(?P<value>.*)$", re.IGNORECASE)
RE_LOCATION = re.compile(r"^\s*Loc\w*\s*[:.]\s*(?P<value>.*)$", re.IGNORECASE)
RE_SHOWING = re.compile(r"^\s*Showing\s+[\d,]+", re.IGNORECASE)
RE_SEARCH = re.compile(r"^\s*Search by school name", re.IGNORECASE)
RE_FILTER_LABEL = re.compile(
    r"^\s*(Region|District|Category|Gender|Accessibility|Course|Trade)\b\s*$",
    re.IGNORECASE,
)
RE_BUTTON = re.compile(r"^\s*(Apply Filters|Clear All|Search)\s*$", re.IGNORECASE)

# Single-word noise that must never become a school name.
STOP_WORDS = {
    "region",
    "district",
    "category",
    "gender",
    "accessibility",
    "course",
    "trade",
    "all districts",
    "all categories",
    "all genders",
    "all schools",
    "all courses",
    "all trades",
    "apply filters",
    "clear all",
    "search",
}


def locate_tesseract() -> str | None:
    """Find the Tesseract binary without hardcoding one install path."""
    env = os.environ.get("TESSERACT_CMD") or os.environ.get("TESSERACT_PATH")
    if env and Path(env).exists():
        return env
    try:
        pytesseract.get_tesseract_version()
        return None  # already reachable (PATH / pytesseract default)
    except Exception:
        pass
    for candidate in (
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
        "/usr/bin/tesseract",
        "/usr/local/bin/tesseract",
        "/opt/homebrew/bin/tesseract",
    ):
        if Path(candidate).exists():
            return candidate
    return None


def normalise_region(value: str) -> str | None:
    """Map OCR text onto a real Ghanaian region name, or None."""
    cleaned = re.sub(r"\s+", " ", value).strip().strip(",.;:")
    if not cleaned:
        return None
    cleaned = re.sub(r"\s+region$", "", cleaned, flags=re.IGNORECASE).strip()
    for region in GHANA_REGIONS:
        if cleaned.lower() == region.lower():
            return region
    compact = re.sub(r"[^a-z]", "", cleaned.lower())
    for region in GHANA_REGIONS:
        if compact == re.sub(r"[^a-z]", "", region.lower()):
            return region
    return None


def clean_school_name(raw: str) -> str:
    name = re.sub(r"\s+", " ", raw).strip(" \t-–—•·|.,;")
    # Kill the trailing field labels if OCR glued them onto the name line.
    name = re.sub(r"\s*(Category|Gender|Location)\s*[:.].*$", "", name, flags=re.IGNORECASE)
    return name.strip(" \t-–—•·|.,;")


def header_region_from_line(line: str) -> str | None:
    """
    Read the Region dropdown value, e.g. "Ashanti" or "Ashanti v" (the chevron
    the OCR likes to glue on). Used as the fallback for a whole screenshot.
    """
    stripped = re.sub(r"[\s]*[vVv∨▾▼^]+$", "", line).strip()
    return normalise_region(stripped)


# --------------------------------------------------------------------------
# Layout-aware OCR: read word boxes, split the page into its card columns,
# then rebuild each column as plain text. (A single-column OCR pass glues the
# three columns of a card grid together.)
# --------------------------------------------------------------------------


def extract_words(image_path: Path, scale: int, psm: str, verbose: bool) -> tuple[list[dict], tuple[int, int]]:
    with Image.open(image_path) as img:
        gray = img.convert("L")
        if scale > 1:
            gray = gray.resize((gray.width * scale, gray.height * scale), Image.LANCZOS)
        size = gray.size
        data = pytesseract.image_to_data(
            gray,
            config=f"--oem 3 --psm {psm}",
            output_type=pytesseract.Output.DICT,
        )

    words: list[dict] = []
    for i, text in enumerate(data.get("text", [])):
        text = (text or "").strip()
        if not text:
            continue
        try:
            conf = float(data["conf"][i])
        except (KeyError, ValueError, TypeError):
            conf = -1.0
        if conf < 30:
            continue
        left = int(data["left"][i])
        top = int(data["top"][i])
        width = int(data["width"][i])
        height = int(data["height"][i])
        if width <= 0 or height <= 0:
            continue
        words.append(
            {"text": text, "left": left, "top": top, "w": width, "h": height, "conf": conf}
        )

    if verbose:
        print(f"  OCR {image_path.name}: {len(words)} words", file=sys.stderr)
    return words, size


def detect_columns(words: list[dict]) -> list[tuple[float, float]]:
    """
    Find the card columns from where the "Category:" labels start.
    Falls back to a single full-width column when the grid is not obvious.
    """
    starts: list[float] = []
    for word in sorted((w for w in words if w["text"].lower().startswith("cat")), key=lambda w: w["left"]):
        left = float(word["left"])
        if starts and left - starts[-1] <= 60:
            continue  # same column, next card
        starts.append(left)

    # Keep only column starts that actually repeat (>= 2 cards).
    repeated: list[float] = []
    for start in starts:
        near = [w for w in words if w["text"].lower().startswith("cat") and abs(w["left"] - start) <= 60]
        if len(near) >= 2:
            repeated.append(start)

    if len(repeated) < 2:
        return [(-1e9, 1e9)]

    edges: list[tuple[float, float]] = []
    for i, start in enumerate(repeated):
        lo = -1e9 if i == 0 else (repeated[i - 1] + start) / 2
        hi = 1e9 if i == len(repeated) - 1 else (start + repeated[i + 1]) / 2
        edges.append((lo, hi))
    return edges


def render_column(words: list[dict], lo: float, hi: float) -> list[str]:
    """Rebuild one column as lines of text, inserting blanks on tall gaps."""
    selected = [w for w in words if lo <= (w["left"] + w["w"] / 2) < hi]
    if not selected:
        return []
    selected.sort(key=lambda w: (w["top"], w["left"]))

    heights = [w["h"] for w in selected]
    median_h = statistics.median(heights) if heights else 16.0
    tolerance = max(8.0, median_h * 0.7)
    gap_threshold = max(18.0, median_h * 1.5)

    lines: list[dict] = []
    for word in selected:
        if lines and abs(word["top"] - lines[-1]["top"]) <= tolerance:
            lines[-1]["words"].append(word)
        else:
            lines.append({"top": word["top"], "words": [word]})

    rendered: list[str] = []
    previous_bottom: float | None = None
    for line in lines:
        line_words = sorted(line["words"], key=lambda w: w["left"])
        text = " ".join(w["text"] for w in line_words)
        bottom = max(w["top"] + w["h"] for w in line_words)
        if previous_bottom is not None and line["top"] - previous_bottom > gap_threshold:
            rendered.append("")
        rendered.append(text)
        previous_bottom = bottom
    return rendered


def ocr_image(image_path: Path, scale: int, psm: str, verbose: bool) -> list[str]:
    """Return one text block per card column for a single screenshot."""
    words, _size = extract_words(image_path, scale, psm, verbose)
    if not words:
        return []
    columns = detect_columns(words)
    blocks: list[str] = []
    for lo, hi in columns:
        lines = render_column(words, lo, hi)
        if lines:
            blocks.append("\n".join(lines))
    return blocks


# --------------------------------------------------------------------------
# Card parsing
# --------------------------------------------------------------------------


def strict_location(value: str) -> tuple[str, str] | None:
    """
    Parse a complete "District, Region" location. Returns None when the region
    is missing or unreadable — the caller then waits for the wrapped line.
    """
    cleaned = re.sub(r"\s+", " ", value).strip(" \t,.;:")
    if "," not in cleaned:
        return None
    district_part, region_part = cleaned.rsplit(",", 1)
    region = normalise_region(region_part)
    district = district_part.strip(" \t,.;:")
    if not region or not district:
        return None
    return district, region


def parse_block(
    text: str,
    source: str,
    warnings: list[str],
    default_region: str | None = None,
) -> list[dict]:
    """
    Turn one column of OCR text into school records.

    A card reads:  Name (1-3 wrapped lines) -> Category -> Gender -> Location.
    Category and Gender are dropped; blank lines are ignored on purpose (the
    padding between name and Category is taller than a line of text).
    """
    cards: list[dict] = []
    pending_name_lines: list[str] = []
    header_region = default_region
    loc_parts: list[str] | None = None

    def emit(district: str, region: str) -> None:
        name = clean_school_name(" ".join(pending_name_lines))
        if not name or name.lower() in STOP_WORDS:
            warnings.append(f"{source}: dropped a card with no usable name ({district!r})")
            return
        cards.append({"name": name, "district": district, "region": region})

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue

        # ---- still finishing a Location that wrapped onto the next line ----
        if loc_parts is not None:
            if RE_CATEGORY.match(line) or RE_GENDER.match(line):
                continue
            joined = " ".join(loc_parts + [line])
            strict = strict_location(joined) if len(line.split()) <= 8 else None
            if strict:
                emit(strict[0], strict[1])
                pending_name_lines = []
                loc_parts = None
                continue
            # Not a continuation — close the card with the screenshot's region.
            if header_region:
                district = re.sub(r"\s+", " ", " ".join(loc_parts)).strip(" \t,.;:")
                emit(district, header_region)
            else:
                warnings.append(f"{source}: no region for {' '.join(loc_parts)!r}")
            pending_name_lines = []
            loc_parts = None
            # fall through: this line belongs to whatever comes next

        loc = RE_LOCATION.match(line)
        if loc:
            value = loc.group("value").strip()
            if not value or value.lower() in {"all districts", "select"}:
                pending_name_lines = []
                continue
            strict = strict_location(value)
            if strict:
                emit(strict[0], strict[1])
                pending_name_lines = []
            else:
                loc_parts = [value]  # wait for the wrapped remainder
            continue

        if RE_CATEGORY.match(line) or RE_GENDER.match(line):
            # Category/Gender sit between the name and the location — ignore.
            continue

        if RE_SHOWING.match(line) or RE_SEARCH.match(line) or RE_BUTTON.match(line):
            pending_name_lines = []
            continue

        if RE_FILTER_LABEL.match(line):
            pending_name_lines = []
            continue

        # The Region dropdown value ("Ashanti") — fallback for cards whose
        # Location line lost its region to OCR.
        if not pending_name_lines:
            maybe_region = header_region_from_line(line)
            if maybe_region and len(line.split()) <= 3:
                header_region = maybe_region
                continue

        candidate = clean_school_name(line)
        if not candidate or candidate.lower() in STOP_WORDS or len(candidate) < 3:
            continue
        if len(line.split()) > 8:
            # Prose from the filter panel ("Courses are offered by ...").
            pending_name_lines = []
            continue
        if len(pending_name_lines) >= 3:
            # Names wrap to at most two lines — anything longer is noise.
            pending_name_lines = [candidate]
        else:
            pending_name_lines.append(candidate)

    if loc_parts:
        warnings.append(f"{source}: unfinished Location {loc_parts!r}")

    return cards


def detect_default_region(blocks: list[str]) -> str | None:
    """The screenshot's Region dropdown — one region per screenshot."""
    for block in blocks:
        for line in block.splitlines():
            region = header_region_from_line(line.strip())
            if region and len(line.split()) <= 3:
                return region
    return None



def dedupe(cards: list[dict]) -> list[dict]:
    seen: set[tuple[str, str]] = set()
    unique: list[dict] = []
    for card in cards:
        key = (card["name"].lower(), card["district"].lower())
        if key in seen:
            continue
        seen.add(key)
        unique.append(card)
    return unique


def main() -> int:
    parser = argparse.ArgumentParser(
        description="OCR the school-card screenshots into region-grouped JSON."
    )
    parser.add_argument(
        "--input",
        default="data/school-screenshots",
        help="Folder holding the screenshots (default: data/school-screenshots)",
    )
    parser.add_argument(
        "--output",
        default="regions_schools.json",
        help="Where to write the JSON (default: regions_schools.json)",
    )
    parser.add_argument("--scale", type=int, default=2, help="Upscale factor before OCR (default 2)")
    parser.add_argument("--psm", default="3", help="Tesseract page segmentation mode (default 3)")
    parser.add_argument("--limit", type=int, default=0, help="Only process the first N images (0 = all)")
    parser.add_argument("--verbose", action="store_true", help="Print per-image progress")
    args = parser.parse_args()

    tesseract = locate_tesseract()
    if tesseract:
        pytesseract.pytesseract.tesseract_cmd = tesseract

    try:
        version = str(pytesseract.get_tesseract_version())
    except Exception as exc:  # pragma: no cover
        print(f"Tesseract is not available: {exc}", file=sys.stderr)
        print("Install it with: winget install UB-Mannheim.TesseractOCR", file=sys.stderr)
        return 1

    input_dir = Path(args.input)
    if not input_dir.is_dir():
        print(f"Input folder not found: {input_dir}", file=sys.stderr)
        return 1

    images = sorted(
        p for p in input_dir.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTS
    )
    if args.limit > 0:
        images = images[: args.limit]
    if not images:
        print(f"No images found in {input_dir}", file=sys.stderr)
        return 1

    print(f"Tesseract {version}", file=sys.stderr)
    print(f"Reading {len(images)} screenshot(s) from {input_dir}", file=sys.stderr)

    grouped: OrderedDict[str, list[dict]] = OrderedDict()
    warnings: list[str] = []
    total_cards = 0

    for index, image_path in enumerate(images, start=1):
        if args.verbose:
            print(f"[{index}/{len(images)}] {image_path.name}", file=sys.stderr)
        try:
            blocks = ocr_image(image_path, args.scale, args.psm, args.verbose)
        except Exception as exc:  # pragma: no cover
            warnings.append(f"{image_path.name}: OCR failed ({exc})")
            continue

        default_region = detect_default_region(blocks)
        cards: list[dict] = []
        for block in blocks:
            cards.extend(parse_block(block, image_path.name, warnings, default_region))

        if not cards:
            warnings.append(f"{image_path.name}: no school cards recognised")
            continue

        for card in cards:
            grouped.setdefault(card["region"], []).append(card)
        total_cards += len(cards)

    # Sort regions alphabetically, schools alphabetically, then de-duplicate.
    output: OrderedDict[str, list[dict]] = OrderedDict()
    for region in sorted(grouped.keys(), key=str.lower):
        schools = dedupe(sorted(grouped[region], key=lambda c: c["name"].lower()))
        output[region] = schools

    output_path = Path(args.output)
    if output_path.parent and str(output_path.parent) not in ("", "."):
        output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as fh:
        json.dump(output, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    counts: dict[str, int] = {}
    for schools in output.values():
        for card in schools:
            counts[card["region"]] = counts.get(card["region"], 0) + 1

    print("", file=sys.stderr)
    print(f"Wrote {output_path.resolve()}", file=sys.stderr)
    print(
        f"{sum(counts.values())} schools across {len(output)} region(s) "
        f"(from {total_cards} recognised cards)",
        file=sys.stderr,
    )
    for region, count in sorted(counts.items(), key=lambda kv: kv[0].lower()):
        print(f"  {region}: {count}", file=sys.stderr)

    if warnings:
        print("", file=sys.stderr)
        print(f"{len(warnings)} warning(s):", file=sys.stderr)
        for warning in warnings[:40]:
            print(f"  - {warning}", file=sys.stderr)
        if len(warnings) > 40:
            print(f"  ... and {len(warnings) - 40} more", file=sys.stderr)

    return 0


if __name__ == "__main__":
    sys.exit(main())
