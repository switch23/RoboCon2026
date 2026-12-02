import random
from math import isfinite
from threading import Event
from time import monotonic, sleep
from typing import Protocol, Sequence


class WanderDevice(Protocol):
    leg_current_angles: Sequence[float]

    def do_action(self, action_name: str, step_count: int = 1, speed: int = 50) -> None:
        ...

    def legs_move(
        self,
        target_angles: Sequence[Sequence[float]],
        immediately: bool = True,
        speed: int = 50,
    ) -> None:
        ...

    def is_legs_done(self) -> bool:
        ...

    def is_tail_done(self) -> bool:
        ...

    def body_stop(self) -> None:
        ...


_TURN_ACTIONS = ("turn_left", "turn_right")
_STAND_SPEED = 80
_SETTLE_SPEED = 100
_SETTLE_TIMEOUT_SECONDS = 2.0
_SETTLE_POLL_SECONDS = 0.005


def _stop_and_settle(dog: WanderDevice) -> None:
    """動作を止め、脚スレッドが移動中のフレームを終えるまで待つ。

    SunFounderの脚スレッドは「先頭フレームをコピー → 移動 → 先頭をpop」の順に処理する。
    そのため移動中に ``body_stop()`` しても移動中のフレームは止まらず、``body_stop()`` は
    すぐに戻ってしまう。直後に積んだフレーム（``close()`` の伏せなど）は、移動が終わったときの
    popで捨てられる。これを防ぐため、現在角度へのフレーム（実際には動かない）を1つ積み、
    バッファが空になるまで待つ。こうすると、移動中のフレームが終わったことを保証できる。
    """
    dog.body_stop()
    dog.legs_move(
        [list(dog.leg_current_angles)],
        immediately=False,
        speed=_SETTLE_SPEED,
    )
    deadline = monotonic() + _SETTLE_TIMEOUT_SECONDS
    while not dog.is_legs_done() and monotonic() < deadline:
        sleep(_SETTLE_POLL_SECONDS)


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
    - 終了時（停止・例外とも）は ``body_stop()`` で積み残した動作を捨て、移動中だった
      脚のフレームが終わるまで待ってから戻る（``_stop_and_settle`` 参照）。そのため戻った直後に
      ``close()`` や ``legs_move()`` を呼んでも、最初のフレームが捨てられることはない。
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
        _stop_and_settle(dog)
