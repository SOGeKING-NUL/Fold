"""
Speech-to-Text (STT)
====================
Turns a voice note into romanised Hinglish or English, which is what the trained
model reads (not Devanagari). Sarvam is used when its key is set, Groq's Whisper
otherwise. The audio stays in memory and neither it nor the transcript is logged.
"""

import re

import requests

SARVAM_URL = "https://api.sarvam.ai/speech-to-text"
GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
GROQ_MODEL = "whisper-large-v3-turbo"


def transcribe_audio(
    audio: bytes,
    filename: str,
    content_type: str,
    sarvam_api_key: str = "",
    groq_api_key: str = "",
) -> str:
    """
    Raises requests.RequestException if the provider cannot be reached or refuses,
    and ValueError if its reply cannot be read.
    """
    files = {"file": (filename, audio, content_type)}
    if sarvam_api_key:
        response = requests.post(
            SARVAM_URL,
            headers={"api-subscription-key": sarvam_api_key},
            files=files,
            data={"model": "saaras:v3", "language_code": "hi-IN", "mode": "translit"},
            timeout=60,
        )
        key = "transcript"
    else:
        response = requests.post(
            GROQ_URL,
            headers={"Authorization": f"Bearer {groq_api_key}"},
            files=files,
            # language=en keeps the output in Latin script: left to itself Whisper writes
            # Hindi in Devanagari. No style prompt: on noise it was paraphrased back with
            # made-up amounts, which were then saved.
            data={"model": GROQ_MODEL, "language": "en", "temperature": "0"},
            timeout=30,
        )
        key = "text"
    response.raise_for_status()

    body = response.json()
    if not isinstance(body, dict) or not isinstance(body.get(key), str):
        raise ValueError("Unexpected reply from the speech service")
    transcript = body[key].strip()

    # Noise comes back as bare punctuation.
    return transcript if re.search(r"\w", transcript) else ""
