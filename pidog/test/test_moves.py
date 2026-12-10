import random
import unittest
from threading import Event, Lock, Thread
from time import sleep
from unittest import mock

from moves import bark_fiercely, rampage, start_barking, wag_and_wander
from moves._common import CROUCH_COORDS, LUNGE_COORDS


class FakeLed:
    """SunFounderの rgb_strip.set_mode と同じく、使えない色名・スタイルを弾く。"""

    COLORS = {"white", "black", "red", "yellow", "green", "blue", "cyan", "magenta", "pink"}
    STYLES = {"monochromatic", "breath", "boom", "bark", "speak", "listen"}

    def __init__(self) -> None:
        self.modes: list[tuple[str, str]] = []

    def set_mode(self, style="breath", color="white", bps=1, brightness=1) -> None:
        if style not in self.STYLES:
            raise ValueError(f"invalid LED style: {style}")
        is_hex = color.startswith("#") and len(color) == 7
        if color.lower() not in self.COLORS and not is_hex:
            raise ValueError(f"invalid LED color: {color}")
        self.modes.append((style, color))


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
        self.leg_current_angles = [10.0] * 8
        self.settle_frames: list[list[list[float]]] = []
        self.rgb_strip = FakeLed()

    def do_action(self, action_name: str, step_count: int = 1, speed: int = 50) -> None:
        if action_name == self._fail_on:
            raise RuntimeError("servo failure")
        self.actions.append((action_name, step_count, speed))

    def legs_move(self, target_angles, immediately: bool = True, speed: int = 50) -> None:
        assert not immediately, "settle frame must not clear the buffer"
        assert self.body_stop_count == 1, "settle frame must be queued after body_stop"
        self.settle_frames.append([list(frame) for frame in target_angles])

    def is_legs_done(self) -> bool:
        # ループ中は用意した値を返し、尽きたら（停止後の待ち合わせでは）空とみなす
        return next(self._legs_done, True)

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
        self.assertEqual(dog.settle_frames, [[[10.0] * 8]])
        self.assertEqual(dog.rgb_strip.modes, [("breath", "pink")])

    def test_returns_without_moving_when_already_stopped(self) -> None:
        stop_event = Event()
        stop_event.set()
        dog = FakeDog(stop_event, legs_done=[], tail_done=[])

        _run(dog, stop_event)

        self.assertEqual(dog.actions, [])
        self.assertEqual(dog.body_stop_count, 1)

    def test_settle_gives_up_when_legs_never_finish(self) -> None:
        stop_event = Event()
        stop_event.set()
        dog = FakeDog(stop_event, legs_done=[False] * 1000, tail_done=[])

        with mock.patch("moves._common._SETTLE_TIMEOUT_SECONDS", 0.02):
            _run(dog, stop_event)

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
    """停止するまでバッファが常に埋まっている実機相当。stop_eventがセットされるまでループし続ける。"""

    def __init__(self) -> None:
        self.body_stop_count = 0
        self.leg_current_angles = [0.0] * 8
        self.rgb_strip = FakeLed()

    def head_move(self, target_yrps, immediately: bool = True, speed: int = 50) -> None:
        pass

    def is_head_done(self) -> bool:
        return False

    def speak(self, name: str, volume: int = 100) -> None:
        pass

    def speak_block(self, name: str, volume: int = 100) -> None:
        pass

    def legs_angle_calculation(self, coords):
        return [0.0] * 8

    def do_action(self, action_name: str, step_count: int = 1, speed: int = 50) -> None:
        pass

    def legs_move(self, target_angles, immediately: bool = True, speed: int = 50) -> None:
        pass

    def is_legs_done(self) -> bool:
        return self.body_stop_count > 0

    def is_tail_done(self) -> bool:
        return False

    def body_stop(self) -> None:
        self.body_stop_count += 1


ALL_MOVES = (wag_and_wander, start_barking, bark_fiercely, rampage)


class MoveThreadTests(unittest.TestCase):
    def test_thread_ends_promptly_after_stop_event(self) -> None:
        for move in ALL_MOVES:
            with self.subTest(move=move.__name__):
                stop_event = Event()
                dog = BusyDog()
                thread = Thread(target=move, args=(dog, stop_event), daemon=True)

                thread.start()
                sleep(0.02)
                stop_event.set()
                thread.join(timeout=1.0)

                self.assertFalse(thread.is_alive())
                self.assertEqual(dog.body_stop_count, 1)


class SimulatedLegsDog:
    """SunFounderの脚スレッドと同じ順番（先頭をコピー → 移動 → 先頭をpop）で処理する偽物。

    pidog-sample/pidog/pidog.py の _legs_action_thread と legs_stop を再現している。
    """

    FRAME_SECONDS = 0.02

    def __init__(self) -> None:
        self._lock = Lock()
        self._buffer: list[list[float]] = []
        self._exit = Event()
        self.leg_current_angles = [0.0] * 8
        self.executed: list[list[float]] = []
        self.rgb_strip = FakeLed()
        self._thread = Thread(target=self._legs_thread, daemon=True)
        self._thread.start()

    def _legs_thread(self) -> None:
        while not self._exit.is_set():
            try:
                with self._lock:
                    self.leg_current_angles = list(self._buffer[0])
                sleep(self.FRAME_SECONDS)  # servo_move
                self.executed.append(self.leg_current_angles)
                with self._lock:
                    self._buffer.pop(0)
            except IndexError:
                sleep(0.001)

    def close(self) -> None:
        self._exit.set()
        self._thread.join()

    def do_action(self, action_name: str, step_count: int = 1, speed: int = 50) -> None:
        if action_name in ("stand", "forward", "turn_left", "turn_right"):
            frames = [[float(i)] * 8 for i in range(1, 9)]
            with self._lock:
                self._buffer += frames * step_count

    def legs_move(self, target_angles, immediately: bool = True, speed: int = 50) -> None:
        if immediately:
            self.body_stop()
        with self._lock:
            self._buffer += [list(frame) for frame in target_angles]

    def is_legs_done(self) -> bool:
        return not self._buffer

    def is_tail_done(self) -> bool:
        return False

    def head_move(self, target_yrps, immediately: bool = True, speed: int = 50) -> None:
        pass

    def is_head_done(self) -> bool:
        return True

    def speak(self, name: str, volume: int = 100) -> None:
        pass

    def speak_block(self, name: str, volume: int = 100) -> None:
        pass

    def legs_angle_calculation(self, coords):
        return [float(sum(coord)) for coord in coords] * 2

    def body_stop(self) -> None:
        with self._lock:
            self._buffer.clear()
        while not self.is_legs_done():
            sleep(0.001)


class MoveSettleTests(unittest.TestCase):
    @mock.patch("moves.level3_rampage._POST_HOWL_PAUSE_SECONDS", 0)
    def test_frame_queued_right_after_return_is_executed(self) -> None:
        for move in ALL_MOVES:
            with self.subTest(move=move.__name__):
                self._check_lie_after_return(move)

    def _check_lie_after_return(self, move) -> None:
        lie = [45.0, -45.0, -45.0, 45.0, 45.0, -45.0, -45.0, 45.0]
        for _ in range(5):
            dog = SimulatedLegsDog()
            try:
                stop_event = Event()
                thread = Thread(
                    target=move,
                    args=(dog, stop_event),
                    kwargs={"poll_interval_seconds": 0.001},
                    daemon=True,
                )
                thread.start()
                sleep(SimulatedLegsDog.FRAME_SECONDS * 2.5)  # フレームの移動中に止める
                stop_event.set()
                thread.join(timeout=1.0)
                self.assertFalse(thread.is_alive())

                dog.legs_move([lie], speed=85)  # Pidog.stop_and_lie() と同じ呼び方
                deadline = 1.0
                while not dog.is_legs_done() and deadline > 0:
                    sleep(0.005)
                    deadline -= 0.005
                sleep(SimulatedLegsDog.FRAME_SECONDS * 2)

                self.assertEqual(dog.executed[-1], lie)
            finally:
                dog.close()


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


class LoopingStopEvent(Event):
    """``wait()`` のたびに偽の時計を ``step`` 秒進め、``loops`` 回目でセットされる停止フラグ。"""

    def __init__(self, loops: int, clock: FakeClock, step: float = 1.0) -> None:
        super().__init__()
        self._remaining = loops
        self._clock = clock
        self._step = step

    def wait(self, timeout: float | None = None) -> bool:
        self._clock.now += self._step
        self._remaining -= 1
        if self._remaining <= 0:
            self.set()
        return self.is_set()


def _flat(coords) -> list[float]:
    return [float(value) for coord in coords for value in coord]


class FakeAngryDog:
    """怒り動作の呼び出しを順に記録する。``legs_angle_calculation`` は座標を平らにして返す。"""

    def __init__(
        self,
        *,
        legs_done: bool = True,
        head_done: bool = True,
        tail_done: bool = True,
        fail_on_speak: bool = False,
    ) -> None:
        self.legs_done = legs_done
        self.head_done = head_done
        self.tail_done = tail_done
        self._fail_on_speak = fail_on_speak
        self.calls: list[tuple] = []
        self.body_stop_count = 0
        self.settle_frames: list[list[list[float]]] = []
        self.leg_current_angles = [10.0] * 8
        self.rgb_strip = FakeLed()

    def do_action(self, action_name: str, step_count: int = 1, speed: int = 50) -> None:
        self.calls.append(("do_action", action_name, step_count, speed))

    def legs_move(self, target_angles, immediately: bool = True, speed: int = 50) -> None:
        frames = [list(frame) for frame in target_angles]
        if self.body_stop_count:
            assert not immediately, "settle frame must not clear the buffer"
            self.settle_frames.append(frames)
            return
        self.calls.append(("legs_move", frames, immediately, speed))

    def head_move(self, target_yrps, immediately: bool = True, speed: int = 50) -> None:
        self.calls.append(("head_move", [list(f) for f in target_yrps], immediately, speed))

    def speak(self, name: str, volume: int = 100) -> None:
        if self._fail_on_speak:
            raise RuntimeError("audio failure")
        self.calls.append(("speak", name, volume))

    def speak_block(self, name: str, volume: int = 100) -> None:
        if self._fail_on_speak:
            raise RuntimeError("audio failure")
        self.calls.append(("speak_block", name, volume))

    def legs_angle_calculation(self, coords):
        return _flat(coords)

    def is_legs_done(self) -> bool:
        return self.legs_done or self.body_stop_count > 0

    def is_head_done(self) -> bool:
        return self.head_done

    def is_tail_done(self) -> bool:
        return self.tail_done

    def body_stop(self) -> None:
        self.body_stop_count += 1

    def sounds(self) -> list[str]:
        return [call[1] for call in self.calls if call[0] == "speak"]

    def of(self, kind: str) -> list[tuple]:
        return [call for call in self.calls if call[0] == kind]


def _run_angry(move, dog: FakeAngryDog, loops: int, **kwargs) -> None:
    clock = FakeClock()
    stop_event = LoopingStopEvent(loops + (move is rampage), clock)
    kwargs.setdefault("rng", random.Random(0))
    move(dog, stop_event, clock=clock, **kwargs)


ANGRY_MOVES = (start_barking, bark_fiercely, rampage)


class AngryMoveCommonTests(unittest.TestCase):
    def test_returns_without_moving_when_already_stopped(self) -> None:
        for move in ANGRY_MOVES:
            with self.subTest(move=move.__name__):
                dog = FakeAngryDog()
                stop_event = Event()
                stop_event.set()
                move(dog, stop_event)
                self.assertEqual(dog.calls, [])
                self.assertEqual(dog.rgb_strip.modes, [])
                self.assertEqual(dog.body_stop_count, 1)

    def test_stops_and_settles_after_loop(self) -> None:
        for move in ANGRY_MOVES:
            with self.subTest(move=move.__name__):
                dog = FakeAngryDog()
                _run_angry(move, dog, loops=3)
                self.assertEqual(dog.of("do_action")[0][:2], ("do_action", "stand"))
                self.assertEqual(len(dog.rgb_strip.modes), 1)
                self.assertEqual(dog.body_stop_count, 1)
                self.assertEqual(dog.settle_frames, [[[10.0] * 8]])

    def test_stops_body_and_propagates_errors(self) -> None:
        for move in ANGRY_MOVES:
            with self.subTest(move=move.__name__):
                dog = FakeAngryDog(fail_on_speak=True)
                with self.assertRaises(RuntimeError):
                    _run_angry(move, dog, loops=3)
                self.assertEqual(dog.body_stop_count, 1)

    def test_is_reproducible_with_seed(self) -> None:
        for move in ANGRY_MOVES:
            with self.subTest(move=move.__name__):
                def calls(seed: int) -> list[tuple]:
                    dog = FakeAngryDog()
                    _run_angry(move, dog, loops=20, rng=random.Random(seed))
                    return dog.calls

                self.assertEqual(calls(7), calls(7))

    def test_rejects_invalid_arguments(self) -> None:
        common = [
            {"bark_interval_seconds": (0, 1)},
            {"bark_interval_seconds": (2, 1)},
            {"bark_interval_seconds": (1, float("inf"))},
            {"volume": 101},
            {"poll_interval_seconds": 0},
        ]
        specific = {
            start_barking: [{"bark_probability": 1.5}, {"head_speed": -1}],
            bark_fiercely: [{"angry_every": 0}, {"body_speed": 101}],
            rampage: [
                {"angry_interval_seconds": (0, 1)},
                {"legs_speed": 101},
                {"tail_wags_per_batch": 0},
            ],
        }
        for move in ANGRY_MOVES:
            for kwargs in common + specific[move]:
                with self.subTest(move=move.__name__, kwargs=kwargs):
                    dog = FakeAngryDog()
                    with self.assertRaises(ValueError):
                        move(dog, Event(), **kwargs)
                    self.assertEqual(dog.calls, [])
                    self.assertEqual(dog.body_stop_count, 0)


class StartBarkingTests(unittest.TestCase):
    def test_sets_led_stands_and_glares(self) -> None:
        dog = FakeAngryDog()
        _run_angry(start_barking, dog, loops=1)
        self.assertEqual(dog.rgb_strip.modes, [("breath", "#ff8000")])
        self.assertEqual(dog.calls[0], ("do_action", "stand", 1, 80))
        self.assertEqual(dog.calls[1], ("head_move", [[0, 0, -10]], False, 80))

    def test_barks_or_growls_at_interval_without_moving(self) -> None:
        dog = FakeAngryDog()
        # 1ループ1秒・間隔3秒なので t=0,3,6 で鳴く
        _run_angry(
            start_barking,
            dog,
            loops=7,
            bark_interval_seconds=(3, 3),
            bark_probability=1.0,
            volume=70,
        )
        self.assertEqual(dog.of("speak"), [("speak", "single_bark_1", 70)] * 3)
        self.assertEqual(dog.of("legs_move"), [])
        self.assertEqual([call[1] for call in dog.of("do_action")], ["stand"])

        dog = FakeAngryDog()
        _run_angry(
            start_barking, dog, loops=7, bark_interval_seconds=(3, 3), bark_probability=0.0
        )
        self.assertEqual(len(dog.sounds()), 3)
        self.assertTrue(all(name.startswith("growl_") for name in dog.sounds()))

    def test_waits_for_head_before_barking(self) -> None:
        dog = FakeAngryDog(head_done=False)
        _run_angry(start_barking, dog, loops=5)
        self.assertEqual(dog.sounds(), [])


class BarkFiercelyTests(unittest.TestCase):
    def test_crouches_then_lunges_with_each_bark(self) -> None:
        dog = FakeAngryDog()
        _run_angry(
            bark_fiercely, dog, loops=3, bark_interval_seconds=(1, 1), angry_every=3, body_speed=88
        )
        crouch, lunge = _flat(CROUCH_COORDS), _flat(LUNGE_COORDS)
        self.assertEqual(dog.rgb_strip.modes, [("bark", "red")])
        self.assertEqual(dog.calls[0][:2], ("do_action", "stand"))
        self.assertEqual(dog.calls[1], ("legs_move", [crouch], False, 88))
        self.assertEqual(dog.sounds(), ["single_bark_2", "single_bark_1", "angry"])
        self.assertEqual(dog.of("legs_move")[1:], [("legs_move", [lunge, crouch], False, 88)] * 3)
        self.assertEqual(len(dog.of("head_move")), 1 + 3)

    def test_waits_for_legs_before_barking(self) -> None:
        dog = FakeAngryDog(legs_done=False)
        _run_angry(bark_fiercely, dog, loops=5)
        self.assertEqual(dog.sounds(), [])


class RampageTests(unittest.TestCase):
    def test_howls_then_waits_two_seconds_before_moving(self) -> None:
        dog = FakeAngryDog()
        clock = FakeClock()

        class RecordingStopEvent(LoopingStopEvent):
            def wait(self, timeout: float | None = None) -> bool:
                dog.calls.append(("wait", timeout))
                return super().wait(timeout)

        rampage(dog, RecordingStopEvent(2, clock), volume=70, clock=clock)
        self.assertEqual(
            dog.calls[:3],
            [("speak_block", "howling", 70), ("wait", 2.0), ("do_action", "stand", 1, 80)],
        )

    def test_stopping_during_howl_pause_skips_rampage(self) -> None:
        dog = FakeAngryDog()
        clock = FakeClock()

        rampage(dog, LoopingStopEvent(1, clock), clock=clock)

        self.assertEqual(dog.calls, [("speak_block", "howling", 100)])
        self.assertEqual(dog.body_stop_count, 1)

    def test_never_queues_locomotion(self) -> None:
        dog = FakeAngryDog()
        _run_angry(rampage, dog, loops=30)
        self.assertEqual({call[1] for call in dog.of("do_action")}, {"stand", "wag_tail"})
        self.assertEqual(dog.rgb_strip.modes, [("boom", "red")])
        self.assertEqual(len(dog.of("legs_move")), 30)

    def test_angry_replaces_bark_when_due(self) -> None:
        dog = FakeAngryDog()
        _run_angry(
            rampage, dog, loops=7, bark_interval_seconds=(1, 1), angry_interval_seconds=(3, 3)
        )
        sounds = dog.sounds()
        self.assertEqual(len(sounds), 7)
        self.assertEqual([i for i, name in enumerate(sounds) if name == "angry"], [3, 6])

    def test_shakes_head_between_barks_and_interrupts_for_bark(self) -> None:
        dog = FakeAngryDog()
        _run_angry(rampage, dog, loops=4, bark_interval_seconds=(2, 2))
        heads = [(frames[0][0], immediately) for _, frames, immediately, _ in dog.of("head_move")]
        # t=0 吠え（首振りを打ち切る）, t=1 首振り, t=2 吠え, t=3 首振り
        self.assertEqual(heads, [(0, True), (40, False), (0, True), (40, False)])

    def test_refills_tail_only_when_empty(self) -> None:
        dog = FakeAngryDog(tail_done=False)
        _run_angry(rampage, dog, loops=5)
        self.assertNotIn("wag_tail", {call[1] for call in dog.of("do_action")})


if __name__ == "__main__":
    unittest.main()
