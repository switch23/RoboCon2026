import unittest
from threading import Event
from unittest.mock import patch

from state_machine import StateActionRunner
from state_machine.state import (
    Level0State,
    Level1State,
    Level2State,
    Level3State,
    StopState,
)


class StateMoveTests(unittest.TestCase):
    @patch("state_machine.state.level0_state.wag_and_wander")
    def test_level0_runs_wag_and_wander(self, move) -> None:
        dog = object()
        stop_event = Event()

        Level0State().run(dog, stop_event)

        move.assert_called_once_with(dog, stop_event)

    @patch("state_machine.state.level1_state.start_barking")
    def test_level1_runs_start_barking(self, move) -> None:
        dog = object()
        stop_event = Event()

        Level1State().run(dog, stop_event)

        move.assert_called_once_with(dog, stop_event)

    @patch("state_machine.state.level2_state.bark_fiercely")
    def test_level2_runs_bark_fiercely(self, move) -> None:
        dog = object()
        stop_event = Event()

        Level2State().run(dog, stop_event)

        move.assert_called_once_with(dog, stop_event)

    @patch("state_machine.state.level3_state.rampage")
    def test_level3_runs_rampage(self, move) -> None:
        dog = object()
        stop_event = Event()

        Level3State().run(dog, stop_event)

        move.assert_called_once_with(dog, stop_event)

    @patch("state_machine.state.stop_state.stop_and_sit")
    def test_stop_state_runs_stop_and_sit(self, move) -> None:
        dog = object()
        stop_event = Event()

        StopState().run(dog, stop_event)

        move.assert_called_once_with(dog, stop_event)


class StateActionRunnerTests(unittest.TestCase):
    @patch("state_machine.state.level0_state.wag_and_wander")
    @patch("state_machine.state.stop_state.stop_and_sit")
    def test_state_change_stops_previous_move_before_starting_stop_state(
        self,
        stop_sit,
        move,
    ) -> None:
        move_started = Event()
        move_stopped = Event()

        def wait_for_stop(_dog, stop_event: Event) -> None:
            move_started.set()
            stop_event.wait()
            move_stopped.set()

        move.side_effect = wait_for_stop
        runner = StateActionRunner(object())
        try:
            runner.activate(Level0State())
            self.assertTrue(move_started.wait(timeout=1))

            runner.activate(StopState())

            self.assertTrue(move_stopped.is_set())
        finally:
            runner.close()

    @patch("state_machine.state.level0_state.wag_and_wander")
    def test_repeated_activation_of_same_state_does_not_restart_move(
        self,
        move,
    ) -> None:
        move_started = Event()

        def wait_for_stop(_dog, stop_event: Event) -> None:
            move_started.set()
            stop_event.wait()

        move.side_effect = wait_for_stop
        runner = StateActionRunner(object())
        try:
            runner.activate(Level0State())
            self.assertTrue(move_started.wait(timeout=1))
            runner.activate(Level0State())
            self.assertEqual(move.call_count, 1)
        finally:
            runner.close()


if __name__ == "__main__":
    unittest.main()
