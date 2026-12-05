from math import isfinite
from queue import Empty
from threading import Event, Thread
from typing import Callable

from event_queue import EventQueue
from event_queue.api_event_poller import ApiEventPoller
from state_machine import StateMachine
from state_machine.state import State


class PollingLoop:
    def __init__(
        self,
        event_queue: EventQueue,
        state_machine: StateMachine,
        on_state: Callable[[State], None] | None = None,
        poll_interval_seconds: float = 0.1,
        api_event_poller: ApiEventPoller | None = None,
    ) -> None:
        if not isfinite(poll_interval_seconds) or poll_interval_seconds <= 0:
            raise ValueError("poll_interval_seconds must be finite and greater than zero")

        self._event_queue = event_queue
        self._state_machine = state_machine
        self._on_state = on_state
        self._poll_interval_seconds = poll_interval_seconds
        self._api_event_poller = api_event_poller

    def poll_once(self) -> State | None:
        try:
            event = self._event_queue.dequeue(timeout=self._poll_interval_seconds)
        except Empty:
            return None

        state = self._state_machine.handle_event(event)
        if self._on_state is not None:
            self._on_state(state)
        return state

    def run(self, stop_event: Event) -> None:
        api_thread = None
        if self._api_event_poller is not None and not stop_event.is_set():
            api_thread = Thread(
                target=self._api_event_poller.run,
                args=(stop_event,),
                daemon=True,
            )
            api_thread.start()

        try:
            while not stop_event.is_set():
                self.poll_once()
        finally:
            if api_thread is not None:
                stop_event.set()
                api_thread.join()
