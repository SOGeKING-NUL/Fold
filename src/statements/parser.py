"""
Indian bank statement PDF -> transaction rows. Pure: bytes in, rows out.

Ruled tables, unruled columns and plain lines are all read the same way, from
word positions: a transaction is a line that starts with a date, the money on it
is the amount and (last) the running balance, and the lines under it are more
narration. The balance decides the direction. Anything that does not add up is
returned as a skipped line, never guessed.
"""

import io
import re
from datetime import date
from decimal import Decimal
from itertools import groupby, islice
from operator import itemgetter

MAX_PAGES = 60
LOCKED = "This PDF is locked. Enter its password."
WRONG_PASSWORD = "That password didn't open the PDF."
SCANNED = "This looks like a scanned statement. Only PDFs with real text can be read for now."
UNREADABLE = "Couldn't read this PDF."


class StatementError(ValueError):
    """The message is safe to show to the user."""


_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
_MON = "|".join(_MONTHS)
_DATE = (
    rf"(\d{{1,2}})(?:[-/.](\d{{1,2}})[-/.]|[-/ .]({_MON})[a-z]*[-/ .,]+)(\d{{4}}|\d{{2}})(?![\d/])"
)
_DATE_RE = re.compile(_DATE, re.I)
_ROW_START = re.compile(r"^(?:\d{1,4}\.?\s+)?" + _DATE, re.I)
_DAY_MONTH = re.compile(rf"^(?:\d{{1,4}}\.?\s+)?\d{{1,2}}[- ](?:{_MON})[a-z]*\b", re.I)
_MONEY = re.compile(
    r"^(?:₹|rs\.?|inr)?(-)?((?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2})(?:\(?(dr|cr)\.?\)?)?$", re.I
)
_MARKERS = {"dr": "expense", "debit": "expense", "cr": "income", "credit": "income"}
_COLUMNS = {
    "date": r"date",
    "desc": r"narration|particulars|description|remarks|details",
    "debit": r"withdrawals?|debits?|dr",
    "credit": r"deposits?|credits?|cr",
    "amount": r"amount|amt",
    "balance": r"balance",
}
_MONEY_COLUMNS = ("debit", "credit", "amount", "balance")
_OPENING = re.compile(r"opening\s+bal|\bb/f\b|brought\s+forward", re.I)
_CLOSING = re.compile(r"closing\s+bal|^(grand\s+)?total\b|carried\s+forward|\bc/f\b", re.I)
_FOOTER = re.compile(
    r"\b(total|closing|opening|balance|statement|generated|computer|registered|regd|legends?|"
    r"abbreviations?|disclaimer|important|gstin|continued|page)\b|www\.|\*{3}",
    re.I,
)


def _text(line: list[dict]) -> str:
    return " ".join(w["text"] for w in line)


# ── Words ──────────────────────────────────────────────────────────────

_LIGATURES = {"ﬀ": "ff", "ﬃ": "ffi", "ﬄ": "ffl", "ﬁ": "fi", "ﬂ": "fl", "ﬆ": "st", "ﬅ": "st"}


def _page_chars(page, layout):
    """A page's characters in drawing order, measured from the top left of the page."""
    from pdfminer.layout import LTChar, LTContainer

    x0, y0, x1, y1 = page.mediabox
    (left, right), (bottom, top) = sorted((x0, x1)), sorted((y0, y1))
    if page.rotate in (90, 270):
        left, bottom, right, top = bottom, left, top, right
    height = top - bottom
    shift = height - top  # a MediaBox need not start at zero

    def walk(items):
        for item in items:
            if isinstance(item, LTChar):
                yield {
                    "text": item.get_text(),
                    "upright": item.upright,
                    "x0": item.x0 + left,
                    "x1": item.x1 + left,
                    "top": height - item.y1 + shift,
                    "bottom": height - item.y0 + shift,
                }
            elif isinstance(item, LTContainer):  # text inside a Form XObject
                yield from walk(item)

    return walk(layout)


def _word(chars: list[dict]) -> dict:
    return {
        "text": "".join(_LIGATURES.get(c["text"], c["text"]) for c in chars),
        "x0": min(c["x0"] for c in chars),
        "x1": max(c["x1"] for c in chars),
        "top": min(c["top"] for c in chars),
        "bottom": max(c["bottom"] for c in chars),
    }


def _words(chars) -> list[dict]:
    """The same words as pdfplumber's extract_words() with its default settings."""
    words: list[dict] = []
    for upright, run in groupby(chars, key=itemgetter("upright")):
        # Rotated text is read downwards, so its lines are columns.
        across, start, end = ("top", "x0", "x1") if upright else ("x0", "top", "bottom")
        run = list(run)
        line_of: dict[float, int] = {}
        number, last = 0, None
        for position in sorted({c[across] for c in run}):
            number += last is not None and position > last + 3
            line_of[position] = number
            last = position
        run.sort(key=lambda c: (line_of[c[across]], c[start], 0 if upright else c[end]))

        word: list[dict] = []
        for char in run:
            text = char["text"]
            blank = text.isspace()
            if word and (
                blank
                or not text
                or line_of[char[across]] != line_of[word[-1][across]]
                or char[start] < word[-1][start]
                or char[start] > word[-1][end] + 3
                or abs(char[across] - word[-1][across]) > 3
            ):
                words.append(_word(word))
                word = []
            if not blank:
                word.append(char)
                if not text:  # an unmapped glyph stands alone
                    words.append(_word(word))
                    word = []
        if word:
            words.append(_word(word))
    return words


def _page_lines(words: list[dict]) -> list[list[dict]]:
    """Words grouped into visual lines, left to right."""
    lines: list[list[dict]] = []
    for word in sorted(words, key=lambda w: (w["top"], w["x0"])):
        if lines and word["top"] - lines[-1][0]["top"] <= 3:
            lines[-1].append(word)
        else:
            lines.append([word])
    for line in lines:
        line.sort(key=lambda w: w["x0"])
    return lines


def _read_pages(data: bytes, password: str | None) -> list[list[list[dict]]]:
    # Imported here so that app startup does not pay for pdfminer.
    from pdfminer.converter import PDFPageAggregator
    from pdfminer.pdfdocument import PDFDocument, PDFPasswordIncorrect
    from pdfminer.pdfinterp import PDFPageInterpreter, PDFResourceManager
    from pdfminer.pdfpage import PDFPage
    from pdfminer.pdfparser import PDFParser

    try:
        document = PDFDocument(PDFParser(io.BytesIO(data)), password=password or "")
        # Pages are counted before any is laid out, so a huge upload stops here.
        pages = list(islice(PDFPage.create_pages(document), MAX_PAGES + 1))
        if len(pages) > MAX_PAGES:
            raise StatementError(f"This PDF has more than {MAX_PAGES} pages.")
        manager = PDFResourceManager()
        device = PDFPageAggregator(manager)
        interpreter = PDFPageInterpreter(manager, device)
        read = []
        for page in pages:
            interpreter.process_page(page)
            read.append(_page_lines(_words(_page_chars(page, device.get_result()))))
        return read
    except StatementError:
        raise
    except PDFPasswordIncorrect:
        raise StatementError(WRONG_PASSWORD if password else LOCKED) from None
    except Exception:  # pdfminer fails on a broken file with all sorts of errors
        raise StatementError(UNREADABLE) from None


# ── Header ─────────────────────────────────────────────────────────────

def _column_words(line: list[dict]) -> dict:
    found = {}
    for word in line:
        token = word["text"].lower().strip("().:,*₹")
        for name, pattern in _COLUMNS.items():
            if re.fullmatch(pattern, token):
                found.setdefault(name, word)
    return found


def _is_data(line: list[dict]) -> bool:
    return bool(_ROW_START.match(_text(line))) or any(_MONEY.match(w["text"]) for w in line)


def _find_header(lines: list[list[dict]]) -> tuple[set[int], dict]:
    """Line numbers of the column header (it may wrap) and where its columns are."""
    for i, line in enumerate(lines):
        here = _column_words(line)
        if not ({"date", "desc"} & here.keys() and len(here) >= 2) or _is_data(line):
            continue
        used, columns = {i}, dict(here)
        for j in (i - 1, i - 2, i + 1, i + 2):
            if not 0 <= j < len(lines) or abs(lines[j][0]["top"] - line[0]["top"]) > 26:
                continue
            extra = _column_words(lines[j])
            if not extra or _is_data(lines[j]):
                continue
            used.add(j)
            for name, word in extra.items():
                columns.setdefault(name, word)
        if len(columns) >= 3 and columns.keys() & {"debit", "credit", "amount"}:
            return used, columns
    return set(), {}


def _nearest(token: dict, columns: dict, names) -> str | None:
    """Closest column by left edge, centre or right edge, whichever way it is aligned."""
    def distance(name):
        head = columns[name]
        return min(
            abs(token["x0"] - head["x0"]),
            abs(token["x1"] - head["x1"]),
            abs(token["x0"] + token["x1"] - head["x0"] - head["x1"]) / 2,
        )

    present = [n for n in names if n in columns]
    return min(present, key=distance) if present else None


# ── Lines ──────────────────────────────────────────────────────────────

def _to_date(match: re.Match) -> date | None:
    day, month_number, month_name, year = match.groups()
    month = int(month_number) if month_number else _MONTHS.index(month_name.lower()) + 1
    try:
        return date(int(year) + (2000 if len(year) == 2 else 0), month, int(day))
    except ValueError:
        return None


def _rejoin_year(line: list[dict], below: list[dict]) -> None:
    """SBI-style narrow date columns print "1 Dec" on one line and "2026" under it."""
    k = 0
    while k < len(line) and below and re.fullmatch(r"20\d\d", below[0]["text"]):
        word = line[k]["text"].lower()
        split_month = k > 0 and word[:3] in _MONTHS and word.isalpha() and line[k - 1]["text"].isdigit()
        if split_month or re.fullmatch(rf"\d{{1,2}}-(?:{_MON})[a-z]*", word):
            line.insert(k + 1, below.pop(0))
            k += 1
        k += 1


def _money(line: list[dict], columns: dict) -> list[dict]:
    """Money on a line, each with its signed value in paise and Dr/Cr marker if any."""
    edges = [columns[n]["x0"] for n in _MONEY_COLUMNS if n in columns]
    left_edge = min(edges) - 60 if edges else 0
    found = []
    taken: set[int] = set()  # a Dr/Cr belongs to one amount only
    for i, word in enumerate(line):
        match = _MONEY.match(word["text"])
        if not match or word["x1"] < left_edge:
            continue
        sign, number, marker = match.groups()
        used = {i}
        if not marker:
            for j in (i + 1, i - 1):
                if 0 <= j < len(line) and j not in taken:
                    other = line[j]["text"].lower().strip("().")
                    # "Debit"/"Credit" spelled out only counts when there is no such column.
                    if other in _MARKERS and (len(other) == 2 or "debit" not in columns):
                        marker, used = other, used | {j}
                        break
        taken |= used
        value = int(Decimal(number.replace(",", "")) * 100)
        found.append({
            "value": -value if sign else value,
            "direction": _MARKERS[marker.lower()] if marker else None,
            "x0": word["x0"],
            "x1": word["x1"],
            "words": used,
        })
    return found


def _narration(words: list[dict]) -> str:
    text = " ".join(w["text"] for w in words if not re.fullmatch(r"\d{6,}|-+|\|", w["text"]))
    return _DATE_RE.sub("", text).strip()  # value dates sitting between the columns


def _join(parts: list[str]) -> str:
    text = ""
    for part in parts:
        # A narration cut mid-token ("UPI-SWIGGY-" / "swiggy@ybl") is glued back.
        glue = "" if not text or text[-1] in "-/@_" else " "
        text += glue + part
    return text


def _clean_description(text: str) -> str:
    text = " ".join(text.split())
    upi = re.search(r"\bUPI\b\s*[-/](.*)", text, re.I)
    if upi:
        separator = "/" if "/" in upi.group(1) else "-"
        for part in upi.group(1).split(separator):
            name = part.split("@")[0].strip()
            if (
                re.search(r"[A-Za-z]{2}", name)
                and not re.fullmatch(r"(?i)dr|cr|p2[amp]|[A-Z]{4}0[A-Z0-9]{6}", name)
                and not re.search(r"(?i)\b(pay|paid|payment|sent|collect|upi)\b", name)
            ):
                return name[:200]
    return text[:200]


def _collect(pages) -> tuple[list[dict], int | None, dict, list[str]]:
    """Candidate rows in page order, the opening balance, the columns and unread lines."""
    rows: list[dict] = []
    skipped: list[str] = []
    opening = None
    columns: dict = {}

    for lines in pages:
        header, found = _find_header(lines)
        columns = found or columns
        # Narration can run over a page break, under the repeated header.
        current = rows[-1] if rows and header else None
        bottom = None

        for i, line in enumerate(lines):
            if not line:
                continue
            if i in header:
                bottom = max(w["bottom"] for w in line)
                continue
            text = _text(line)
            below = lines[i + 1] if i + 1 < len(lines) else []
            if below and _DAY_MONTH.match(text) and not _ROW_START.match(text):
                _rejoin_year(line, below)
                text = _text(line)
            money = _money(line, columns)

            if _OPENING.search(text):
                source = money
                if not source and below and not _ROW_START.match(_text(below)):
                    source = _money(below, {})
                if source and opening is None:
                    entry = source[-1] if _ROW_START.match(text) else source[0]
                    opening = -entry["value"] if entry["direction"] == "expense" else entry["value"]
                current = None
                continue
            if header and i < min(header):
                continue
            if _CLOSING.search(text):
                current = None
                continue

            start = _ROW_START.match(text)
            # A date to the right of the date column is narration, not a new row.
            if start and "date" in columns and line[0]["x0"] > columns["date"]["x1"] + 5:
                start = None

            if start:
                if not money:
                    if not re.search(r"\bto\b", text, re.I) and text[start.end():].strip():
                        skipped.append(text)
                    current = None
                    continue
                offset, lead = 0, 0
                while lead < len(line) and offset < start.end():
                    offset += len(line[lead]["text"]) + 1
                    lead += 1
                taken = set().union(*(m["words"] for m in money))
                rest = [(j, w) for j, w in enumerate(line) if j >= lead and j not in taken]
                words = [w for j, w in rest if j < min(taken)]
                current = {
                    "day": _to_date(start),
                    "parts": [_narration(words) or _narration([w for _, w in rest])],
                    "money": money,
                    "raw": text,
                    "indent": line[0]["x1"],
                }
                rows.append(current)
                bottom = max(w["bottom"] for w in line)
            elif (
                current is not None
                and not money
                and bottom is not None
                and line[0]["top"] - bottom <= 14
                and line[0]["x0"] >= current["indent"] - 2
                and not _FOOTER.search(text)
            ):
                # ponytail: narration is assumed to sit under its date line; a layout that
                # centres the date in a tall cell would need the table's horizontal rules.
                current["parts"].append(_narration(line))
                current["raw"] += " " + text
                bottom = max(w["bottom"] for w in line)
            else:
                current = None

    return rows, opening, columns, skipped


def _split_balance(row: dict, columns: dict, has_balance: bool) -> None:
    """Fill in the row's amount, balance and whatever says which way the money went."""
    money = row["money"]
    balance = None
    if has_balance and len(money) >= 2:
        balance, money = money[-1], money[:-1]
    elif has_balance and columns and _nearest(money[0], columns, _MONEY_COLUMNS) == "balance":
        balance, money = money[0], []

    nonzero = [m for m in money if m["value"]]  # some banks print 0.00 in the unused column
    row["amount"] = abs(nonzero[0]["value"]) if len(nonzero) == 1 else None
    row["balance"] = None
    if balance:
        overdrawn = balance["direction"] == "expense"
        row["balance"] = -abs(balance["value"]) if overdrawn else balance["value"]

    row["marker"] = row["column"] = None
    if row["amount"]:
        entry = nonzero[0]
        row["marker"] = entry["direction"]
        if "debit" in columns and "credit" in columns:
            nearest = _nearest(entry, columns, _MONEY_COLUMNS)
            row["column"] = {"debit": "expense", "credit": "income"}.get(nearest)


def _chain_matches(rows: list[dict]) -> int:
    return sum(
        a["balance"] is not None and b["balance"] is not None
        and abs(b["balance"] - a["balance"]) == b["amount"]
        for a, b in zip(rows, rows[1:])
    )


def parse_statement(data: bytes, password: str | None) -> tuple[list[dict], list[str]]:
    """
    Returns (rows, skipped_lines). Each row is
    {"date": date, "description": str, "amount_minor": int, "type": "income"|"expense"}.
    Raises StatementError for a locked, scanned, oversized or unreadable PDF.
    """
    pages = _read_pages(data, password)
    if not any(pages):
        raise StatementError(SCANNED)

    found, opening, columns, skipped = _collect(pages)
    if columns:
        has_balance = "balance" in columns
    else:
        has_balance = sum(len(r["money"]) >= 2 for r in found) * 2 > len(found)
    for row in found:
        _split_balance(row, columns, has_balance)
    if _chain_matches(found[::-1]) > _chain_matches(found):  # newest first
        found.reverse()

    rows = []
    previous = opening
    for row in found:
        amount, balance = row["amount"], row["balance"]
        direction = None
        if amount and balance is not None and previous is not None:
            change = balance - previous
            if abs(change) == amount:
                direction = "income" if change > 0 else "expense"
                if row["marker"] not in (None, direction):
                    direction = None
        elif amount:
            direction = row["marker"] or row["column"]
        previous = balance

        if direction and row["day"]:
            rows.append({
                "date": row["day"],
                "description": _clean_description(_join(row["parts"])),
                "amount_minor": amount,
                "type": direction,
            })
        else:
            skipped.append(row["raw"])

    return rows, skipped
