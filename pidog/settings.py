"""環境変数から読む設定。ハードウェアに依存しないので、実機なしでテストできる。"""

import logging
import os
from typing import Mapping

DEFAULT_EVENT_API_BASE_URL = "http://localhost:8000"

# IdlingEventを積む間隔（秒）。固定。レベルごとの長さは、必要なIdlingEventの数で決める。
IDLING_TICK_SECONDS = 1.0

# 次のレベルへ進むのに必要なIdlingEventの数の環境変数（Level0→1, 1→2, 2→3の順）。
IDLING_EVENTS_ENV_NAMES = (
    "PIDOG_IDLING_EVENTS_LEVEL0",
    "PIDOG_IDLING_EVENTS_LEVEL1",
    "PIDOG_IDLING_EVENTS_LEVEL2",
)
DEFAULT_IDLING_EVENTS = 5

_REMOVED_IDLING_INTERVAL_ENV_NAME = "PIDOG_IDLING_INTERVAL_SECONDS"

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


def read_idling_event_counts(
    env: Mapping[str, str] | None = None,
) -> tuple[int, int, int]:
    """次のレベルへ進むのに必要なIdlingEventの数を、Level0・1・2の順に返す。"""
    env = os.environ if env is None else env

    if env.get(_REMOVED_IDLING_INTERVAL_ENV_NAME, "").strip():
        _LOGGER.warning(
            "%s is no longer used. IdlingEvents are now emitted every %s second(s); "
            "set %s to choose how many events each level needs.",
            _REMOVED_IDLING_INTERVAL_ENV_NAME,
            IDLING_TICK_SECONDS,
            ", ".join(IDLING_EVENTS_ENV_NAMES),
        )

    counts = []
    for name in IDLING_EVENTS_ENV_NAMES:
        raw = env.get(name, "").strip()
        if not raw:
            counts.append(DEFAULT_IDLING_EVENTS)
            continue
        try:
            value = int(raw)
        except ValueError:
            raise ValueError(f"{name} must be an integer, got {raw!r}") from None
        if value < 1:
            raise ValueError(f"{name} must be at least 1, got {raw!r}")
        counts.append(value)
    return counts[0], counts[1], counts[2]
