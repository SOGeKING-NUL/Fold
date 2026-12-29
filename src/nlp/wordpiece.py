"""
BERT uncased tokenizer: text -> token ids, the same ids as the `tokenizers` package
gives for my_finetuned_distilbert_v3/tokenizer.json, without that package's ~30 MB.
"""

import json
import unicodedata
from functools import lru_cache

CLS, SEP, UNK = 101, 102, 100
MAX_TOKENS = 128
_MAX_WORD = 100


def _is_cjk(cp: int) -> bool:
    return (
        0x4E00 <= cp <= 0x9FFF or 0x3400 <= cp <= 0x4DBF or 0x20000 <= cp <= 0x2A6DF
        or 0x2A700 <= cp <= 0x2B81F or 0x2B920 <= cp <= 0x2CEAF
        or 0xF900 <= cp <= 0xFAFF or 0x2F800 <= cp <= 0x2FA1F
    )


@lru_cache(maxsize=4096)
def _clean(char: str) -> str:
    """One character as BERT sees it: dropped, spaced out or kept."""
    if char in "\t\n\r":
        return " "
    if char == "\ufffd" or unicodedata.category(char) in ("Cc", "Cf", "Cn", "Co"):
        return ""
    if char.isspace():
        return " "
    if _is_cjk(ord(char)):
        return f" {char} "
    return char


@lru_cache(maxsize=4096)
def _split_mark(char: str) -> str:
    """Lowercase; accents go; punctuation (any ASCII symbol) becomes its own word."""
    category = unicodedata.category(char)
    if category == "Mn":
        return ""
    if category[0] == "P" or (char.isascii() and not char.isalnum() and not char.isspace()):
        return f" {char} "
    return char.lower()


class WordPiece:
    def __init__(self, tokenizer_json: str):
        with open(tokenizer_json, encoding="utf-8") as f:
            self._vocab: dict[str, int] = json.load(f)["model"]["vocab"]

    def _word(self, word: str) -> list[int]:
        """Longest known pieces, left to right; one unknown piece makes the word [UNK]."""
        if len(word) > _MAX_WORD:
            return [UNK]
        ids, start = [], 0
        while start < len(word):
            prefix = "##" if start else ""
            for end in range(len(word), start, -1):
                piece = self._vocab.get(prefix + word[start:end])
                if piece is not None:
                    break
            else:
                return [UNK]
            ids.append(piece)
            start = end
        return ids

    def encode(self, text: str) -> list[int]:
        text = unicodedata.normalize("NFD", "".join(map(_clean, text)))
        text = "".join(map(_split_mark, text))
        ids = [CLS]
        for word in text.split():
            ids += self._word(word)
            if len(ids) >= MAX_TOKENS:
                break
        return ids[:MAX_TOKENS - 1] + [SEP]
