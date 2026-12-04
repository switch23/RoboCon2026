import random
from threading import Event

from ._common import (
    MoveDevice,
    require_positive_count,
    require_positive_seconds,
    require_percent,
    stop_and_settle,
)

WanderDevice = MoveDevice
"""レベル0で使う機能。互換のための別名。"""

_TURN_ACTIONS = ("turn_left", "turn_right")
_STAND_SPEED = 80
_LED = {"style": "breath", "color": "pink", "bps": 1, "brightness": 0.8}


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

    - 最初にLEDを平常時（ピンクの呼吸）にして立ち上がり、その後は「前進 → ランダムに左右旋回」を繰り返す。障害物回避はしない。
    - 尻尾は脚とは独立に、尾のバッファが空になるたびに補充して振り続ける。
    - 終了時（停止・例外とも）は ``body_stop()`` で積み残した動作を捨て、移動中だった
      脚のフレームが終わるまで待ってから戻る（``_common.stop_and_settle`` 参照）。そのため戻った直後に
      ``close()`` や ``legs_move()`` を呼んでも、最初のフレームが捨てられることはない。
      姿勢は歩行途中のまま残るため、姿勢を整えるのは次に動かす側の責任。
    - 停止までの遅れは最大で ``poll_interval_seconds`` ＋実行中の1フレーム分。
    """
    require_positive_count("forward_steps", forward_steps)
    require_positive_count("turn_steps", turn_steps)
    require_positive_count("tail_wags_per_batch", tail_wags_per_batch)
    require_percent("walk_speed", walk_speed)
    require_percent("tail_speed", tail_speed)
    require_positive_seconds("poll_interval_seconds", poll_interval_seconds)

    chooser = rng if rng is not None else random.Random()

    try:
        if stop_event.is_set():
            return
        dog.rgb_strip.set_mode(**_LED)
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
        stop_and_settle(dog)
