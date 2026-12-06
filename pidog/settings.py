"""環境変数から読む設定。ハードウェアに依存しないので、実機なしでテストできる。"""

import logging
import os
from math import isfinite
from typing import Mapping

DEFAULT_EVENT_API_BASE_URL = "http://localhost:8000"
DEFAULT_IDLING_INTERVAL_SECONDS = 5.0

_LOGGER = logging.getLogger(__name__)


def read_event_api_base_url(env: Mapping[str, str] | None = None) -> str:
    env = os.environ if env is None else env
    value = env.get("PIDOG_EVENT_API_BASE_URL", "").strip()
    if not value:
        _LOGGER.warning(
            "PIDOG_EVENT_API_BASE_URL is not set; falling back to %s "
            "(PiDog cannot reach the PC through localhost). "
            "With sudo, pass it on the command line: "
            "sudo PIDOG_EVENT_API_BASE_URL=http://<PC>.local:8000 python3 main.py",
            DEFAULT_EVENT_API_BASE_URL,
        )
        return DEFAULT_EVENT_API_BASE_URL
    return value


def read_idling_interval_seconds(env: Mapping[str, str] | None = None) -> float:
    env = os.environ if env is None else env
    raw = env.get("PIDOG_IDLING_INTERVAL_SECONDS", "").strip()
    if not raw:
        return DEFAULT_IDLING_INTERVAL_SECONDS
    try:
        value = float(raw)
    except ValueError:
        raise ValueError(
            f"PIDOG_IDLING_INTERVAL_SECONDS must be a number, got {raw!r}"
        ) from None
    if not isfinite(value) or value <= 0:
        raise ValueError(
            f"PIDOG_IDLING_INTERVAL_SECONDS must be finite and greater than zero, got {raw!r}"
        )
    return value
