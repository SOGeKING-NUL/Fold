"""
Finds the amount in a message: "chai 20 gpay" -> 20.0.

Every number is a candidate. One with a currency next to it wins; numbers that
look like something else (card digits, dates, quantities) lose; otherwise the
first one is taken.
"""

import re

_NUMBER = re.compile(
    r"(?<!\w)(?<!\d[.,/:-])"  # not inside a word, date, time or longer number
    r"(?P<currency>₹|(?:rs\.?|inr|rupees?)(?![a-z]))?\s*"
    r"(?P<number>\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)"
    r"(?:\s*(?P<unit>k|hazaa?r|thousand|lakhs?|lacs?|crores?)\b)?"
    r"(?P<after>\s*(?:₹|/-|(?:rs|inr|rupees?|rupaye?|rupay|rupya|rupaiya|bucks)\b))?"
    r"(?!\w|[.,/:-]\d)",
    re.I,
)
_UNITS = {"k": 1e3, "h": 1e3, "t": 1e3, "l": 1e5, "c": 1e7}  # by first letter
_MONTHS = r"jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec"
_PHONE = re.compile(r"(?:\+91[\s-]?)?(?<!\d)[6-9]\d{4}[\s-]?\d{5}(?!\d)")
_OTHER_BEFORE = re.compile(
    r"(?:\b(?:ending(?: in| with)?|a/c|account|acct|card|no\.?|number|ref|id|txn|order|invoice"
    rf"|bill no|utr|phone|mobile|(?:{_MONTHS})[a-z]*)|[x*]{{2,}}|\#)\s*[:#.]?\s*$",
    re.I,
)
_OTHER_AFTER = re.compile(
    r"\s*%|\s*(?:am|pm|kg|km|gb|mb|days?|months?|years?|people|persons?|friends?|items?|pcs"
    rf"|tickets?|plates?|cups?|log|din|mahine)\b|(?:st|nd|rd|th)?[\s-]*(?:{_MONTHS})[a-z]*\b",
    re.I,
)


def find_amount(text: str) -> float | None:
    """The amount in rupees, or None when no number looks like one."""
    text = _PHONE.sub(" ", text[:2000])  # the classifier reads less than this too
    best = None
    for match in _NUMBER.finditer(text):
        number = match["number"].replace(",", "")
        value = float(number)
        if match["unit"]:
            value = round(value * _UNITS[match["unit"][0].lower()], 2)
        if value <= 0:
            continue

        score = 0
        if match["currency"] or match["after"]:
            score = 4
        elif len(number.split(".")[0]) >= 9:  # a reference number
            continue
        else:
            if _OTHER_BEFORE.search(text[max(0, match.start() - 24):match.start()]):
                score -= 3
            if _OTHER_AFTER.match(text, match.end()):
                score -= 3
            if value <= 12 or re.fullmatch(r"(?:19|20)\d\d", number):  # a quantity or a year
                score -= 1
        if best is None or score > best[0]:
            best = score, value
    return best[1] if best else None
