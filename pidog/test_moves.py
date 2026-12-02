import random
import unittest
from threading import Event, Thread

from moves import wag_and_wander


class FakeDog:
    """do_actionの呼び出しを記録する。is_tail_doneが呼ばれた回数がstop_afterに達したらstop_eventをセットする。"""

    def __init__(
        self,
        stop_event: Event,
        legs_done: list[bool],
        tail_done: list[bool],
        fail_on: str | None = None,
    ) -> None:
        self._stop_event = stop_event
        self._legs_done = iter(legs_done)
        self._tail_done = iter(tail_done)
        self._remaining_loops = len(tail_done)
        self._fail_on = fail_on
        self.actions: list[tuple[str, int, int]] = []
        self.body_stop_count = 0

    def do_action(self, action_name: str, step_count: int = 1, speed: int = 50) -> None:
        if action_name == self._fail_on:
            raise RuntimeError("servo failure")
        self.actions.append((action_name, step_count, speed))

    def is_legs_done(self) -> bool:
        return next(self._legs_done)

    def is_tail_done(self) -> bool:
        self._remaining_loops -= 1
        if self._remaining_loops == 0:
            self._stop_event.set()
        return next(self._tail_done)

    def body_stop(self) -> None:
        self.body_stop_count += 1


def _run(dog: FakeDog, stop_event: Event, **kwargs) -> None:
    kwargs.setdefault("rng", random.Random(0))
    wag_and_wander(dog, stop_event, poll_interval_seconds=0.001, **kwargs)


class WagAndWanderTests(unittest.TestCase):
    def test_stands_then_refills_legs_and_tail_only_when_empty(self) -> None:
        stop_event = Event()
        dog = FakeDog(stop_event, legs_done=[True, False, True], tail_done=[True, False, False])

        _run(
            dog,
            stop_event,
            forward_steps=3,
            turn_steps=2,
            tail_wags_per_batch=4,
            walk_speed=90,
            tail_speed=95,
        )

        names = [name for name, _, _ in dog.actions]
        self.assertEqual(names[0], "stand")
        self.assertEqual(names.count("forward"), 2)
        self.assertEqual(names.count("wag_tail"), 1)
        self.assertEqual(names[1], "forward")
        self.assertIn(names[2], ("turn_left", "turn_right"))
        self.assertEqual(names[3], "wag_tail")
        self.assertIn(("forward", 3, 90), dog.actions)
        self.assertIn(("wag_tail", 4, 95), dog.actions)
        self.assertEqual(dog.actions[2][1:], (2, 90))
        self.assertEqual(dog.body_stop_count, 1)

    def test_returns_without_moving_when_already_stopped(self) -> None:
        stop_event = Event()
        stop_event.set()
        dog = FakeDog(stop_event, legs_done=[], tail_done=[])

        _run(dog, stop_event)

        self.assertEqual(dog.actions, [])
        self.assertEqual(dog.body_stop_count, 1)

    def test_stops_body_and_propagates_errors(self) -> None:
        stop_event = Event()
        dog = FakeDog(stop_event, legs_done=[True], tail_done=[True], fail_on="forward")

        with self.assertRaises(RuntimeError):
            _run(dog, stop_event)

        self.assertEqual(dog.body_stop_count, 1)

    def test_turn_direction_is_reproducible_with_seed(self) -> None:
        def turns(seed: int) -> list[str]:
            stop_event = Event()
            dog = FakeDog(stop_event, legs_done=[True] * 10, tail_done=[False] * 10)
            _run(dog, stop_event, rng=random.Random(seed))
            return [name for name, _, _ in dog.actions if name.startswith("turn_")]

        self.assertEqual(len(turns(42)), 10)
        self.assertEqual(turns(42), turns(42))

    def test_rejects_invalid_arguments(self) -> None:
        invalid = [
            {"forward_steps": 0},
            {"turn_steps": 0},
            {"tail_wags_per_batch": 0},
            {"walk_speed": 101},
            {"tail_speed": -1},
            {"poll_interval_seconds": 0},
            {"poll_interval_seconds": float("nan")},
        ]
        for kwargs in invalid:
            with self.subTest(kwargs=kwargs):
                stop_event = Event()
                dog = FakeDog(stop_event, legs_done=[], tail_done=[])
                with self.assertRaises(ValueError):
                    wag_and_wander(dog, stop_event, **kwargs)
                self.assertEqual(dog.actions, [])
                self.assertEqual(dog.body_stop_count, 0)


class BusyDog:
    """バッファが常に埋まっている実機相当。stop_eventがセットされるまでループし続ける。"""

    def __init__(self) -> None:
        self.body_stop_count = 0

    def do_action(self, action_name: str, step_count: int = 1, speed: int = 50) -> None:
        pass

    def is_legs_done(self) -> bool:
        return False

    def is_tail_done(self) -> bool:
        return False

    def body_stop(self) -> None:
        self.body_stop_count += 1


class WagAndWanderThreadTests(unittest.TestCase):
    def test_thread_ends_promptly_after_stop_event(self) -> None:
        stop_event = Event()
        dog = BusyDog()
        thread = Thread(target=wag_and_wander, args=(dog, stop_event), daemon=True)

        thread.start()
        stop_event.set()
        thread.join(timeout=1.0)

        self.assertFalse(thread.is_alive())
        self.assertEqual(dog.body_stop_count, 1)


if __name__ == "__main__":
    unittest.main()
