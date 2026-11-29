from threading import Event
from math import isfinite
from time import monotonic
from typing import Protocol

from .event_queue import EventQueue
from .events import StopEvent


class TouchSensorReader(Protocol):
    def read(self) -> str:
        ...


class TouchStopEventProducer:
    _TOUCHED_STATES = frozenset({"L", "LS", "R", "RS"})

    def __init__(
        self,
        touch_sensor: TouchSensorReader,
        event_queue: EventQueue,
        poll_interval_seconds: float = 0.05,
    ) -> None:
        if not isfinite(poll_interval_seconds) or poll_interval_seconds <= 0:
            raise ValueError("poll_interval_seconds must be finite and greater than zero")

        self._touch_sensor = touch_sensor
        self._event_queue = event_queue
        self._poll_interval_seconds = poll_interval_seconds
        self._was_touched = False

    def poll_once(self) -> bool:
        touch_state = self._touch_sensor.read()
        if touch_state not in self._TOUCHED_STATES and touch_state != "N":
            raise ValueError(f"unsupported dual-touch state: {touch_state!r}")

        is_touched = touch_state in self._TOUCHED_STATES
        event_enqueued = is_touched and not self._was_touched
        if event_enqueued:
            self._event_queue.enqueue(StopEvent())
        self._was_touched = is_touched
        return event_enqueued

    def run(self, stop_event: Event) -> None:
        try:
            while not stop_event.is_set():
                started_at = monotonic()
                self.poll_once()
                remaining = self._poll_interval_seconds - (monotonic() - started_at)
                if remaining > 0:
                    stop_event.wait(remaining)
        finally:
            stop_event.set()
