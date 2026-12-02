import random
from math import isfinite
from threading import Event
from typing import Protocol


class WanderDevice(Protocol):
    def do_action(self, action_name: str, step_count: int = 1, speed: int = 50) -> None:
        ...

    def is_legs_done(self) -> bool:
        ...

    def is_tail_done(self) -> bool:
        ...

    def body_stop(self) -> None:
        ...


_TURN_ACTIONS = ("turn_left", "turn_right")
_STAND_SPEED = 80


def _require_positive_count(name: str, value: int) -> None:
    if value < 1:
        raise ValueError(f"{name} must be at least 1")


def _require_speed(name: str, value: int) -> None:
    if not 0 <= value <= 100:
        raise ValueError(f"{name} must be between 0 and 100")


def wag_and_wander(
    dog: WanderDevice,
    stop_event: Event,
    *,
    forward_steps: int = 2,
    turn_steps: int = 1,
    tail_wags_per_batch: int = 5,
    walk_speed: int = 98,
    tail_speed: int = 99,
    poll_interval_seconds: float = 0.05,
    rng: random.Random | None = None,
) -> None:
    """レベル0の動作：尻尾を振りながら歩き回る。

    ``stop_event`` がセットされるまでブロックして動作を続ける。別スレッドで起動し、
    止めるときは ``stop_event.set()`` してから ``join()`` すること。

    - 最初に立ち上がり、その後は「前進 → ランダムに左右旋回」を繰り返す。障害物回避はしない。
    - 尻尾は脚とは独立に、尾のバッファが空になるたびに補充して振り続ける。
    - 終了時（停止・例外とも）は ``body_stop()`` で積み残した動作を捨てる。
      姿勢は歩行途中のまま残るため、姿勢を整えるのは次に動かす側の責任。
    - 停止までの遅れは最大で ``poll_interval_seconds`` ＋実行中の1フレーム分。
    """
    _require_positive_count("forward_steps", forward_steps)
    _require_positive_count("turn_steps", turn_steps)
    _require_positive_count("tail_wags_per_batch", tail_wags_per_batch)
    _require_speed("walk_speed", walk_speed)
    _require_speed("tail_speed", tail_speed)
    if not isfinite(poll_interval_seconds) or poll_interval_seconds <= 0:
        raise ValueError("poll_interval_seconds must be finite and greater than zero")

    chooser = rng if rng is not None else random.Random()

    try:
        if stop_event.is_set():
            return
        dog.do_action("stand", speed=_STAND_SPEED)
        while not stop_event.is_set():
            if dog.is_legs_done():
                dog.do_action("forward", step_count=forward_steps, speed=walk_speed)
                dog.do_action(
                    chooser.choice(_TURN_ACTIONS),
                    step_count=turn_steps,
                    speed=walk_speed,
                )
            if dog.is_tail_done():
                dog.do_action("wag_tail", step_count=tail_wags_per_batch, speed=tail_speed)
            stop_event.wait(poll_interval_seconds)
    finally:
        dog.body_stop()
