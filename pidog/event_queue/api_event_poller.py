import json
import logging
from math import isfinite
from threading import Event
from time import monotonic
from typing import Callable
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from .event_queue import EventQueue
from .producer import ActivityEventProducer

_LOGGER = logging.getLogger(__name__)


class EventApiError(RuntimeError):
    pass


class ApiEventPoller:
    def __init__(
        self,
        event_queue: EventQueue,
        api_base_url: str,
        poll_interval_seconds: float = 1.0,
        request_timeout_seconds: float = 2.0,
        idling_interval_seconds: float = 5.0,
        clock: Callable[[], float] = monotonic,
    ) -> None:
        if not isfinite(poll_interval_seconds) or poll_interval_seconds <= 0:
            raise ValueError("poll_interval_seconds must be finite and greater than zero")
        if not isfinite(request_timeout_seconds) or request_timeout_seconds <= 0:
            raise ValueError(
                "request_timeout_seconds must be finite and greater than zero"
            )

        parsed_url = urlsplit(api_base_url)
        if (
            parsed_url.scheme not in {"http", "https"}
            or not parsed_url.netloc
            or parsed_url.query
            or parsed_url.fragment
        ):
            raise ValueError("api_base_url must be an HTTP(S) base URL")

        self._event_queue = event_queue
        self._event_api_url = f"{api_base_url.rstrip('/')}/event"
        self._poll_interval_seconds = poll_interval_seconds
        self._request_timeout_seconds = request_timeout_seconds
        self._clock = clock
        self._activity_event_producer = ActivityEventProducer(
            event_queue,
            idling_interval_seconds=idling_interval_seconds,
        )

    def poll_once(self) -> bool:
        request = Request(
            self._event_api_url,
            headers={"Accept": "application/json"},
            method="GET",
        )
        with urlopen(request, timeout=self._request_timeout_seconds) as response:
            if response.status != 200:
                raise EventApiError(
                    f"event API returned HTTP {response.status}, expected 200"
                )
            try:
                payload = json.loads(response.read())
            except (UnicodeDecodeError, json.JSONDecodeError) as error:
                raise EventApiError("event API returned invalid JSON") from error

        if not isinstance(payload, dict) or "event" not in payload:
            raise EventApiError("event API JSON must contain an 'event' property")

        event_value = payload["event"]
        if event_value is None:
            self._activity_event_producer.reset_idling_timer(
                timestamp=self._clock(),
            )
            return False
        if type(event_value) is int and event_value == 0:
            is_active = False
        elif type(event_value) is int and event_value == 1:
            is_active = True
        else:
            raise EventApiError("event API 'event' must be 0, 1, or null")
        return self._activity_event_producer.observe(
            is_active,
            timestamp=self._clock(),
        )

    def run(self, stop_event: Event) -> None:
        while not stop_event.is_set():
            try:
                self.poll_once()
            except (EventApiError, URLError, TimeoutError, OSError) as error:
                _LOGGER.warning("Event API polling failed: %s", error)
            if stop_event.wait(self._poll_interval_seconds):
                return
