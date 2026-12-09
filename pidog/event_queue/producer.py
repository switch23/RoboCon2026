from math import isfinite
from time import monotonic

from .event_queue import EventQueue
from .events import ActiveEvent, IdlingEvent


class ActivityEventProducer:
    def __init__(
        self,
        event_queue: EventQueue,
        idling_interval_seconds: float = 1.0,
    ) -> None:
        if not isfinite(idling_interval_seconds) or idling_interval_seconds <= 0:
            raise ValueError("idling_interval_seconds must be finite and greater than zero")

        self._event_queue = event_queue
        self._idling_interval_seconds = idling_interval_seconds
        self._is_active: bool | None = None
        self._next_idling_event_at: float | None = None
        self._last_observed_at: float | None = None

    def observe(self, is_active: bool, timestamp: float | None = None) -> bool:
        if not isinstance(is_active, bool):
            raise TypeError("is_active must be a bool")

        observed_at = monotonic() if timestamp is None else timestamp
        self._validate_timestamp(observed_at)

        if self._is_active is None:
            self._is_active = is_active
            if is_active:
                self._event_queue.enqueue(ActiveEvent(occurred_at=observed_at))
                return True
            else:
                self._next_idling_event_at = (
                    observed_at + self._idling_interval_seconds
                )
                return False

        if is_active:
            if not self._is_active:
                self._event_queue.enqueue(ActiveEvent(occurred_at=observed_at))
                self._next_idling_event_at = None
                self._is_active = True
                return True
            self._is_active = True
            return False

        if self._is_active:
            self._is_active = False
            self._next_idling_event_at = (
                observed_at + self._idling_interval_seconds
            )
            return False

        return self._enqueue_due_idling_events(observed_at)

    def reset_idling_timer(self, timestamp: float | None = None) -> None:
        observed_at = monotonic() if timestamp is None else timestamp
        self._validate_timestamp(observed_at)
        if self._is_active is False:
            self._next_idling_event_at = (
                observed_at + self._idling_interval_seconds
            )

    def _enqueue_due_idling_events(self, observed_at: float) -> bool:
        next_event_at = self._next_idling_event_at
        enqueued = False
        while next_event_at is not None and observed_at >= next_event_at:
            self._event_queue.enqueue(IdlingEvent(occurred_at=next_event_at))
            enqueued = True
            next_event_at += self._idling_interval_seconds
        self._next_idling_event_at = next_event_at
        return enqueued

    def _validate_timestamp(self, timestamp: float) -> None:
        if not isfinite(timestamp):
            raise ValueError("timestamp must be finite")
        if (
            self._last_observed_at is not None
            and timestamp < self._last_observed_at
        ):
            raise ValueError("timestamp must not move backwards")
        self._last_observed_at = timestamp
