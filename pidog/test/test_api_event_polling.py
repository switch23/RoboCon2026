import unittest
from io import BytesIO
from queue import Empty
from threading import Event
from unittest.mock import patch

from event_queue import ActiveEvent, EventQueue, IdlingEvent, StopEvent
from event_queue.api_event_poller import ApiEventPoller, EventApiError
from polling import PollingLoop
from state_machine import StateMachine
from state_machine.state import Level1State


class FakeResponse(BytesIO):
    def __init__(self, status: int, body: bytes) -> None:
        super().__init__(body)
        self.status = status


class FakeClock:
    def __init__(self, now: float = 0.0, step: float = 0.0) -> None:
        self.now = now
        self.step = step

    def __call__(self) -> float:
        current = self.now
        self.now += self.step
        return current

    def advance(self, seconds: float) -> None:
        self.now += seconds


class ApiEventPollingTests(unittest.TestCase):
    def setUp(self) -> None:
        self.event_queue = EventQueue()
        self.clock = FakeClock()
        self.api_poller = ApiEventPoller(
            self.event_queue,
            api_base_url="http://example.test/api/",
            idling_interval_seconds=5.0,
            clock=self.clock,
        )

    def test_repeated_idling_state_enqueues_only_after_five_seconds(self) -> None:
        with patch(
            "event_queue.api_event_poller.urlopen",
            side_effect=lambda *args, **kwargs: FakeResponse(200, b'{"event": 0}'),
        ) as urlopen:
            self.assertFalse(self.api_poller.poll_once())
            self.clock.advance(4.9)
            self.assertFalse(self.api_poller.poll_once())
            self.clock.advance(0.1)
            self.assertTrue(self.api_poller.poll_once())

        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, "http://example.test/api/event")
        self.assertEqual(request.get_method(), "GET")
        event = self.event_queue.dequeue(timeout=0)
        self.assertIsInstance(event, IdlingEvent)
        self.assertEqual(event.occurred_at, 5)
        with self.assertRaises(Empty):
            self.event_queue.dequeue(timeout=0)

    def test_only_activity_state_changes_enqueue_events(self) -> None:
        responses = iter(
            [
                b'{"event": 1}',
                b'{"event": 1}',
                b'{"event": 0}',
                b'{"event": 0}',
                b'{"event": 1}',
            ]
        )
        with patch(
            "event_queue.api_event_poller.urlopen",
            side_effect=lambda *args, **kwargs: FakeResponse(200, next(responses)),
        ):
            self.assertTrue(self.api_poller.poll_once())
            self.clock.advance(1)
            self.assertFalse(self.api_poller.poll_once())
            self.clock.advance(1)
            self.assertFalse(self.api_poller.poll_once())
            self.clock.advance(4)
            self.assertFalse(self.api_poller.poll_once())
            self.clock.advance(1)
            self.assertTrue(self.api_poller.poll_once())

        events = [self.event_queue.dequeue(timeout=0) for _ in range(2)]
        self.assertTrue(all(isinstance(event, ActiveEvent) for event in events))
        with self.assertRaises(Empty):
            self.event_queue.dequeue(timeout=0)

    def test_ignores_null_event(self) -> None:
        with patch(
            "event_queue.api_event_poller.urlopen",
            return_value=FakeResponse(200, b'{"event": null}'),
        ):
            self.assertFalse(self.api_poller.poll_once())

        with self.assertRaises(Empty):
            self.event_queue.dequeue(timeout=0)

    def test_null_resets_idle_timer_without_enqueuing_an_event(self) -> None:
        responses = iter(
            [
                b'{"event": 0}',
                b'{"event": null}',
                b'{"event": 0}',
                b'{"event": 0}',
            ]
        )
        with patch(
            "event_queue.api_event_poller.urlopen",
            side_effect=lambda *args, **kwargs: FakeResponse(200, next(responses)),
        ):
            self.assertFalse(self.api_poller.poll_once())
            self.clock.advance(4.9)
            self.assertFalse(self.api_poller.poll_once())
            self.clock.advance(0.1)
            self.assertFalse(self.api_poller.poll_once())
            self.clock.advance(4.9)
            self.assertTrue(self.api_poller.poll_once())

        event = self.event_queue.dequeue(timeout=0)
        self.assertIsInstance(event, IdlingEvent)
        self.assertEqual(event.occurred_at, 9.9)
        with self.assertRaises(Empty):
            self.event_queue.dequeue(timeout=0)

    def test_null_does_not_change_state_machine_state(self) -> None:
        state_machine = StateMachine()
        state_machine.handle_event(StopEvent())
        state_machine.handle_event(IdlingEvent())
        state_machine.handle_event(IdlingEvent())
        previous_state = state_machine.current_state
        poller = PollingLoop(
            self.event_queue,
            state_machine,
            api_event_poller=self.api_poller,
        )

        with patch(
            "event_queue.api_event_poller.urlopen",
            return_value=FakeResponse(200, b'{"event": null}'),
        ):
            self.assertFalse(self.api_poller.poll_once())
        self.assertIsNone(poller.poll_once())

        self.assertIs(state_machine.current_state, previous_state)

    def test_rejects_non_200_and_invalid_event_payloads(self) -> None:
        responses = (
            FakeResponse(503, b'{"event": 0}'),
            FakeResponse(200, b'{"event": 2}'),
            FakeResponse(200, b'{"wrong": 0}'),
            FakeResponse(200, b"not-json"),
        )
        for response in responses:
            with self.subTest(response=response.status):
                with patch("event_queue.api_event_poller.urlopen", return_value=response):
                    with self.assertRaises(EventApiError):
                        self.api_poller.poll_once()

    def test_run_routes_api_event_through_queue_to_state_machine(self) -> None:
        state_machine = StateMachine()
        state_machine.handle_event(StopEvent())
        stop_event = Event()
        states = []

        def stop_after_level_one(state) -> None:
            states.append(state)
            if isinstance(state, Level1State):
                stop_event.set()

        clock = FakeClock(step=1)
        api_poller = ApiEventPoller(
            self.event_queue,
            api_base_url="http://example.test",
            poll_interval_seconds=0.001,
            idling_interval_seconds=5,
            clock=clock,
        )
        poller = PollingLoop(
            self.event_queue,
            state_machine,
            on_state=stop_after_level_one,
            poll_interval_seconds=0.001,
            api_event_poller=api_poller,
        )
        with patch(
            "event_queue.api_event_poller.urlopen",
            side_effect=lambda *args, **kwargs: FakeResponse(200, b'{"event": 0}'),
        ):
            poller.run(stop_event)

        self.assertEqual(len(states), 1)
        self.assertIsInstance(state_machine.current_state, Level1State)

    def test_rejects_invalid_api_base_url(self) -> None:
        with self.assertRaises(ValueError):
            ApiEventPoller(EventQueue(), api_base_url="example.test")


if __name__ == "__main__":
    unittest.main()
