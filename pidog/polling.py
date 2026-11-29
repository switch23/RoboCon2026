from math import isfinite
from queue import Empty
from threading import Event
from typing import Callable

from event_queue import EventQueue
from state_machine import StateMachine
from state_machine.state import InactivityState


class PollingLoop:
    def __init__(
        self,
        event_queue: EventQueue,
        state_machine: StateMachine,
        on_state: Callable[[InactivityState], None] | None = None,
        poll_interval_seconds: float = 0.1,
    ) -> None:
        if not isfinite(poll_interval_seconds) or poll_interval_seconds <= 0:
            raise ValueError("poll_interval_seconds must be finite and greater than zero")

        self._event_queue = event_queue
        self._state_machine = state_machine
        self._on_state = on_state
        self._poll_interval_seconds = poll_interval_seconds

    def poll_once(self) -> InactivityState | None:
        try:
            event = self._event_queue.dequeue(timeout=self._poll_interval_seconds)
        except Empty:
            return None

        state = self._state_machine.handle_event(event)
        if self._on_state is not None:
            self._on_state(state)
        return state

    def run(self, stop_event: Event) -> None:
        while not stop_event.is_set():
            self.poll_once()
