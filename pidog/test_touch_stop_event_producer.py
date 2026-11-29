import unittest
from threading import Event

from event_queue import EventQueue, StopEvent, TouchStopEventProducer
from sensor import DualTouchSensor


class FakeTouchReader:
    def __init__(self, states: list[str]) -> None:
        self._states = iter(states)

    def read(self) -> str:
        return next(self._states)


class FakeTouchSource:
    def __init__(self, states: list[str]) -> None:
        self.dual_touch = FakeTouchReader(states)


class TouchStopEventProducerTests(unittest.TestCase):
    def test_enqueues_once_per_touch_and_allows_a_later_touch(self) -> None:
        event_queue = EventQueue()
        sensor = DualTouchSensor(FakeTouchSource(["N", "L", "LS", "N", "R"]))
        producer = TouchStopEventProducer(sensor, event_queue)

        self.assertFalse(producer.poll_once())
        self.assertTrue(producer.poll_once())
        self.assertFalse(producer.poll_once())
        self.assertFalse(producer.poll_once())
        self.assertTrue(producer.poll_once())

        self.assertIsInstance(event_queue.dequeue(timeout=0), StopEvent)
        self.assertIsInstance(event_queue.dequeue(timeout=0), StopEvent)

    def test_rejects_unknown_touch_states(self) -> None:
        sensor = DualTouchSensor(FakeTouchSource(["unknown"]))
        producer = TouchStopEventProducer(sensor, EventQueue())

        with self.assertRaises(ValueError):
            producer.poll_once()

    def test_requires_a_positive_poll_interval(self) -> None:
        sensor = DualTouchSensor(FakeTouchSource([]))

        with self.assertRaises(ValueError):
            TouchStopEventProducer(sensor, EventQueue(), poll_interval_seconds=0)


if __name__ == "__main__":
    unittest.main()
