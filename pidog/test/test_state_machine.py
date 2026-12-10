import unittest

from event_queue import ActiveEvent, EventQueue, IdlingEvent, StopEvent
from state_machine import StateMachine
from state_machine.state import (
    Level0State,
    Level1State,
    Level2State,
    Level3State,
    State,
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


class IdlingEventCountTests(unittest.TestCase):
    COUNTS = {Level0State: 2, Level1State: 3, Level2State: 1}

    def _running_machine(self) -> StateMachine:
        state_machine = StateMachine(idling_events_to_advance=self.COUNTS)
        state_machine.handle_event(StopEvent())
        return state_machine

    def _feed_idling(self, state_machine: StateMachine, count: int) -> State:
        state = state_machine.current_state
        for _ in range(count):
            state = state_machine.handle_event(IdlingEvent())
        return state

    def test_each_level_needs_its_own_number_of_idling_events(self) -> None:
        state_machine = self._running_machine()

        self.assertIsInstance(self._feed_idling(state_machine, 1), Level0State)
        self.assertIsInstance(self._feed_idling(state_machine, 1), Level1State)
        self.assertIsInstance(self._feed_idling(state_machine, 2), Level1State)
        self.assertIsInstance(self._feed_idling(state_machine, 1), Level2State)
        self.assertIsInstance(self._feed_idling(state_machine, 1), Level3State)
        self.assertIsInstance(self._feed_idling(state_machine, 10), Level3State)

    def test_counter_restarts_after_each_transition(self) -> None:
        state_machine = self._running_machine()
        self._feed_idling(state_machine, 2)  # Level1へ

        # Level0で数えた分がLevel1に持ち越されない
        self.assertIsInstance(self._feed_idling(state_machine, 2), Level1State)
        self.assertIsInstance(self._feed_idling(state_machine, 1), Level2State)

    def test_active_event_resets_the_counter(self) -> None:
        state_machine = self._running_machine()
        self._feed_idling(state_machine, 1)

        state_machine.handle_event(ActiveEvent())

        self.assertIsInstance(self._feed_idling(state_machine, 1), Level0State)
        self.assertIsInstance(self._feed_idling(state_machine, 1), Level1State)

    def test_stop_and_resume_resets_the_counter(self) -> None:
        state_machine = self._running_machine()
        self._feed_idling(state_machine, 1)

        state_machine.handle_event(StopEvent())
        state_machine.handle_event(StopEvent())

        self.assertIsInstance(state_machine.current_state, Level0State)
        self.assertIsInstance(self._feed_idling(state_machine, 1), Level0State)
        self.assertIsInstance(self._feed_idling(state_machine, 1), Level1State)

    def test_idling_events_in_stop_state_are_not_counted(self) -> None:
        state_machine = StateMachine(idling_events_to_advance=self.COUNTS)
        self._feed_idling(state_machine, 5)

        state_machine.handle_event(StopEvent())

        self.assertIsInstance(self._feed_idling(state_machine, 1), Level0State)

    def test_partial_configuration_keeps_default_of_one(self) -> None:
        state_machine = StateMachine(idling_events_to_advance={Level1State: 2})
        state_machine.handle_event(StopEvent())

        self.assertIsInstance(self._feed_idling(state_machine, 1), Level1State)
        self.assertIsInstance(self._feed_idling(state_machine, 1), Level1State)
        self.assertIsInstance(self._feed_idling(state_machine, 1), Level2State)

    def test_rejects_invalid_counts(self) -> None:
        for count in [0, -1, 1.5, True, "2"]:
            with self.subTest(count=count):
                with self.assertRaises(ValueError):
                    StateMachine(idling_events_to_advance={Level0State: count})

    def test_rejects_states_that_cannot_be_configured(self) -> None:
        for state_type in [Level3State, StopState]:
            with self.subTest(state_type=state_type.__name__):
                with self.assertRaises(ValueError):
                    StateMachine(idling_events_to_advance={state_type: 2})


if __name__ == "__main__":
    unittest.main()
