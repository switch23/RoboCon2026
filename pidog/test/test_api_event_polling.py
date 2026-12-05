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


class ApiEventPollingTests(unittest.TestCase):
    def setUp(self) -> None:
        self.event_queue = EventQueue()
        self.api_poller = ApiEventPoller(
            self.event_queue,
            api_base_url="http://example.test/api/",
        )

    def test_polls_event_endpoint_with_get_and_enqueues_idling_event(self) -> None:
        with patch(
            "event_queue.api_event_poller.urlopen",
            return_value=FakeResponse(200, b'{"event": 0}'),
        ) as urlopen:
            self.assertTrue(self.api_poller.poll_once())

        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, "http://example.test/api/event")
        self.assertEqual(request.get_method(), "GET")
        self.assertIsInstance(self.event_queue.dequeue(timeout=0), IdlingEvent)

    def test_enqueues_active_event_for_one(self) -> None:
        with patch(
            "event_queue.api_event_poller.urlopen",
            return_value=FakeResponse(200, b'{"event": 1}'),
        ):
            self.assertTrue(self.api_poller.poll_once())

        self.assertIsInstance(self.event_queue.dequeue(timeout=0), ActiveEvent)

    def test_ignores_null_event(self) -> None:
        with patch(
            "event_queue.api_event_poller.urlopen",
            return_value=FakeResponse(200, b'{"event": null}'),
        ):
            self.assertFalse(self.api_poller.poll_once())

        with self.assertRaises(Empty):
            self.event_queue.dequeue(timeout=0)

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

        api_poller = ApiEventPoller(
            self.event_queue,
            api_base_url="http://example.test",
            poll_interval_seconds=10,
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
            return_value=FakeResponse(200, b'{"event": 0}'),
        ):
            poller.run(stop_event)

        self.assertEqual(len(states), 1)
        self.assertIsInstance(state_machine.current_state, Level1State)

    def test_rejects_invalid_api_base_url(self) -> None:
        with self.assertRaises(ValueError):
            ApiEventPoller(EventQueue(), api_base_url="example.test")


if __name__ == "__main__":
    unittest.main()
