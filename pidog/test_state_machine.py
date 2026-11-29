import unittest

from event_queue import ActiveEvent, EventQueue, IdlingEvent, StopEvent
from state_machine import StateMachine
from state_machine.state import (
    Level0State,
    Level1State,
    Level2State,
    Level3State,
    StopState,
)


class StateMachineTests(unittest.TestCase):
    def test_states_expose_their_level(self) -> None:
        self.assertEqual(Level0State.level, 0)
        self.assertEqual(Level1State.level, 1)
        self.assertEqual(Level2State.level, 2)
        self.assertEqual(Level3State.level, 3)

    def test_idling_events_advance_state_and_saturate_at_level_three(self) -> None:
        state_machine = StateMachine()

        self.assertIsInstance(state_machine.current_state, StopState)
        state_machine.handle_event(StopEvent())
        self.assertIsInstance(state_machine.current_state, Level0State)
        self.assertIsInstance(state_machine.handle_event(IdlingEvent()), Level1State)
        self.assertIsInstance(state_machine.handle_event(IdlingEvent()), Level2State)
        self.assertIsInstance(state_machine.handle_event(IdlingEvent()), Level3State)
        self.assertIsInstance(state_machine.handle_event(IdlingEvent()), Level3State)

    def test_active_event_resets_state_to_level_zero(self) -> None:
        state_machine = StateMachine()
        state_machine.handle_event(StopEvent())
        for _ in range(3):
            state_machine.handle_event(IdlingEvent())

        state_machine.handle_event(ActiveEvent())

        self.assertIsInstance(state_machine.current_state, Level0State)

    def test_external_queue_can_deliver_events_to_state_machine(self) -> None:
        event_queue = EventQueue()
        state_machine = StateMachine()
        event_queue.enqueue(StopEvent())
        event_queue.enqueue(IdlingEvent())

        state_machine.handle_event(event_queue.dequeue(timeout=0))
        state = state_machine.handle_event(event_queue.dequeue(timeout=0))

        self.assertIsInstance(state, Level1State)

    def test_rejects_unsupported_events(self) -> None:
        with self.assertRaises(TypeError):
            StateMachine().handle_event(object())

    def test_stop_event_transitions_from_every_inactivity_state(self) -> None:
        for idling_events in range(4):
            with self.subTest(idling_events=idling_events):
                state_machine = StateMachine()
                state_machine.handle_event(StopEvent())
                for _ in range(idling_events):
                    state_machine.handle_event(IdlingEvent())

                state = state_machine.handle_event(StopEvent())

                self.assertIsInstance(state, StopState)
                self.assertNotIsInstance(state, Level0State)

    def test_stop_state_ignores_activity_events(self) -> None:
        state_machine = StateMachine()

        self.assertIsInstance(state_machine.handle_event(ActiveEvent()), StopState)
        self.assertIsInstance(state_machine.handle_event(IdlingEvent()), StopState)

    def test_second_stop_event_resumes_at_level_zero(self) -> None:
        state_machine = StateMachine()
        self.assertIsInstance(state_machine.current_state, StopState)
        state_machine.handle_event(StopEvent())
        self.assertIsInstance(state_machine.current_state, Level0State)
        state_machine.handle_event(StopEvent())

        state = state_machine.handle_event(StopEvent())

        self.assertIsInstance(state, Level0State)


if __name__ == "__main__":
    unittest.main()
