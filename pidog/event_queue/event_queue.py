from queue import Empty, Queue

from .events import ActiveEvent, IdlingEvent, StateMachineEvent, StopEvent


class EventQueue:
    def __init__(self) -> None:
        self._queue: Queue[StateMachineEvent] = Queue()

    def enqueue(self, event: StateMachineEvent) -> None:
        if not isinstance(event, (ActiveEvent, IdlingEvent, StopEvent)):
            raise TypeError(
                "event must be an ActiveEvent, IdlingEvent, or StopEvent"
            )
        self._queue.put(event)

    def dequeue(self, timeout: float | None = None) -> StateMachineEvent:
        """Return the next event, raising queue.Empty if timeout expires."""
        return self._queue.get(timeout=timeout)


__all__ = ["Empty", "EventQueue"]