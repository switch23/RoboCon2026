import unittest
from queue import Empty

from event_queue import (
    ActiveEvent,
    ActivityEventProducer,
    EventQueue,
    IdlingEvent,
    StopEvent,
)


class EventQueueTests(unittest.TestCase):
    def test_dequeues_events_in_enqueue_order(self) -> None:
        event_queue = EventQueue()
        active_event = ActiveEvent()
        idling_event = IdlingEvent()

        event_queue.enqueue(active_event)
        event_queue.enqueue(idling_event)

        self.assertIs(event_queue.dequeue(), active_event)
        self.assertIs(event_queue.dequeue(), idling_event)

    def test_dequeue_raises_empty_when_timeout_expires(self) -> None:
        with self.assertRaises(Empty):
            EventQueue().dequeue(timeout=0)

    def test_rejects_unsupported_event_types(self) -> None:
        with self.assertRaises(TypeError):
            EventQueue().enqueue(object())

    def test_enqueues_stop_event(self) -> None:
        event_queue = EventQueue()
        stop_event = StopEvent()

        event_queue.enqueue(stop_event)

        self.assertIs(event_queue.dequeue(timeout=0), stop_event)


class ActivityEventProducerTests(unittest.TestCase):
    def test_emits_active_only_when_activity_state_changes(self) -> None:
        event_queue = EventQueue()
        producer = ActivityEventProducer(event_queue, idling_interval_seconds=5.0)

        producer.observe(True, timestamp=0)
        producer.observe(True, timestamp=1)
        producer.observe(False, timestamp=2)
        producer.observe(False, timestamp=3)
        producer.observe(True, timestamp=4)

        events = [event_queue.dequeue(timeout=0) for _ in range(2)]
        self.assertIsInstance(events[0], ActiveEvent)
        self.assertIsInstance(events[1], ActiveEvent)
        self.assertEqual([event.occurred_at for event in events], [0, 4])
        with self.assertRaises(Empty):
            event_queue.dequeue(timeout=0)

    def test_emits_idling_event_at_each_five_second_threshold(self) -> None:
        event_queue = EventQueue()
        producer = ActivityEventProducer(event_queue, idling_interval_seconds=5.0)

        producer.observe(False, timestamp=0)
        producer.observe(False, timestamp=4.9)
        producer.observe(False, timestamp=10)
        producer.observe(False, timestamp=15)

        events = [event_queue.dequeue(timeout=0) for _ in range(3)]
        self.assertTrue(all(isinstance(event, IdlingEvent) for event in events))
        self.assertEqual([event.occurred_at for event in events], [5, 10, 15])
        with self.assertRaises(Empty):
            event_queue.dequeue(timeout=0)

    def test_active_event_cancels_pending_idling_ticks(self) -> None:
        event_queue = EventQueue()
        producer = ActivityEventProducer(event_queue, idling_interval_seconds=5.0)

        producer.observe(False, timestamp=0)
        producer.observe(True, timestamp=12)

        event = event_queue.dequeue(timeout=0)
        self.assertIsInstance(event, ActiveEvent)
        self.assertEqual(event.occurred_at, 12)
        with self.assertRaises(Empty):
            event_queue.dequeue(timeout=0)

    def test_rejects_non_monotonic_observation_timestamps(self) -> None:
        producer = ActivityEventProducer(EventQueue())
        producer.observe(True, timestamp=2)

        with self.assertRaises(ValueError):
            producer.observe(False, timestamp=1)


if __name__ == "__main__":
    unittest.main()
