import unittest
from threading import Event
from unittest.mock import Mock, patch

from moves.stop_state import stop_and_sit


class StopOnWait:
    def __init__(self) -> None:
        self.stopped = False

    def is_set(self) -> bool:
        return self.stopped

    def wait(self, timeout: float) -> bool:
        self.stopped = True
        return True


class StopAndSitTests(unittest.TestCase):
    def test_sits_and_waits_until_legs_are_done(self) -> None:
        dog = Mock()
        dog.is_legs_done.side_effect = [False, True]

        with patch("moves.stop_state.stop_and_settle") as settle:
            stop_and_sit(dog, Event(), poll_interval_seconds=0.001)

        dog.do_action.assert_called_once_with("sit", speed=25)
        self.assertEqual(dog.is_legs_done.call_count, 2)
        settle.assert_not_called()

    def test_interrupted_sit_stops_and_settles_the_body(self) -> None:
        dog = Mock()
        dog.is_legs_done.return_value = False
        stop_event = StopOnWait()

        with patch("moves.stop_state.stop_and_settle") as settle:
            stop_and_sit(dog, stop_event, poll_interval_seconds=0.001)

        dog.do_action.assert_called_once_with("sit", speed=25)
        settle.assert_called_once_with(dog)

    def test_does_not_start_sit_when_already_stopped(self) -> None:
        dog = Mock()
        stop_event = Event()
        stop_event.set()

        stop_and_sit(dog, stop_event)

        dog.do_action.assert_not_called()


if __name__ == "__main__":
    unittest.main()
