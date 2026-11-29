import unittest
from threading import Event

from event_queue import ActiveEvent, EventQueue, IdlingEvent, StopEvent
from polling import PollingLoop
from state_machine import StateMachine
from state_machine.state import Level0State, Level1State, Level2State, StopState


class PollingLoopTests(unittest.TestCase):
    def test_poll_once_dequeues_event_and_notifies_state_machine(self) -> None:
        event_queue = EventQueue()
        state_machine = StateMachine()
        reported_states = []
        loop = PollingLoop(
            event_queue,
            state_machine,
            on_state=reported_states.append,
            poll_interval_seconds=0.001,
        )

        event_queue.enqueue(StopEvent())
        event_queue.enqueue(IdlingEvent())
        loop.poll_once()
        state = loop.poll_once()

        self.assertIsInstance(state, Level1State)
        self.assertIs(state_machine.current_state, state)
        self.assertEqual(len(reported_states), 2)
        self.assertIsInstance(reported_states[0], Level0State)
        self.assertIs(reported_states[1], state)

    def test_poll_once_returns_none_when_queue_is_empty(self) -> None:
        state_machine = StateMachine()
        loop = PollingLoop(
            EventQueue(),
            state_machine,
            poll_interval_seconds=0.001,
        )

        self.assertIsNone(loop.poll_once())
        self.assertIsInstance(state_machine.current_state, StopState)

    def test_poll_once_routes_stop_event_to_stop_state(self) -> None:
        event_queue = EventQueue()
        state_machine = StateMachine()
        loop = PollingLoop(
            event_queue,
            state_machine,
            poll_interval_seconds=0.001,
        )
        event_queue.enqueue(StopEvent())
        event_queue.enqueue(StopEvent())

        loop.poll_once()
        state = loop.poll_once()

        self.assertIsInstance(state, StopState)
        self.assertIs(state_machine.current_state, state)

    def test_second_queued_stop_event_resumes_at_level_zero(self) -> None:
        event_queue = EventQueue()
        state_machine = StateMachine()
        loop = PollingLoop(
            event_queue,
            state_machine,
            poll_interval_seconds=0.001,
        )
        event_queue.enqueue(StopEvent())
        event_queue.enqueue(StopEvent())
        event_queue.enqueue(StopEvent())

        self.assertIsInstance(loop.poll_once(), Level0State)
        self.assertIsInstance(loop.poll_once(), StopState)
        self.assertIsInstance(loop.poll_once(), Level0State)

    def test_run_dispatches_events_until_stop_event_is_set(self) -> None:
        event_queue = EventQueue()
        state_machine = StateMachine()
        stop_event = Event()
        reported_states = []

        def stop_after_level_one(state) -> None:
            reported_states.append(state)
            if isinstance(state, Level1State):
                stop_event.set()

        event_queue.enqueue(StopEvent())
        event_queue.enqueue(IdlingEvent())
        event_queue.enqueue(ActiveEvent())
        loop = PollingLoop(
            event_queue,
            state_machine,
            on_state=stop_after_level_one,
            poll_interval_seconds=0.001,
        )
        loop.run(stop_event)

        self.assertEqual(len(reported_states), 2)
        self.assertIsInstance(state_machine.current_state, Level1State)
        self.assertIsInstance(event_queue.dequeue(timeout=0), ActiveEvent)

    def test_rejects_non_positive_or_non_finite_poll_intervals(self) -> None:
        for interval in (0, -0.1, float("nan"), float("inf")):
            with self.subTest(interval=interval):
                with self.assertRaises(ValueError):
                    PollingLoop(EventQueue(), StateMachine(), poll_interval_seconds=interval)


if __name__ == "__main__":
    unittest.main()
