from queue import Empty, Queue

from .events import ActivityEvent, ActiveEvent, IdlingEvent


class EventQueue:
    def __init__(self) -> None:
        self._queue: Queue[ActivityEvent] = Queue()

    def enqueue(self, event: ActivityEvent) -> None:
        if not isinstance(event, (ActiveEvent, IdlingEvent)):
            raise TypeError("event must be an ActiveEvent or IdlingEvent")
        self._queue.put(event)

    def dequeue(self, timeout: float | None = None) -> ActivityEvent:
        """Return the next event, raising queue.Empty if timeout expires."""
        return self._queue.get(timeout=timeout)


__all__ = ["Empty", "EventQueue"]