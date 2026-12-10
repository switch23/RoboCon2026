import random
from threading import Event
from time import monotonic
from typing import Callable, Protocol, Sequence

from ._common import (
    CROUCH_COORDS,
    LUNGE_COORDS,
    AngryDevice,
    IntervalTimer,
    require_interval,
    require_percent,
    require_positive_count,
    require_positive_seconds,
    stop_and_settle,
)

_STAND_SPEED = 80
_POST_HOWL_PAUSE_SECONDS = 2.0
_LED = {"style": "boom", "color": "red", "bps": 3, "brightness": 1}

# 脚先の座標 [前後, 高さ]（左前・右前・左後・右後）。立ち姿勢は actions_dictionary の stand と同じ。
_STAND_COORDS = [[-15, 95], [-15, 95], [5, 90], [5, 90]]
# 足踏み：前脚を片方ずつ持ち上げる（高さを縮める）。
_LIFT_LEFT_FRONT_COORDS = [[-15, 75], [-15, 95], [5, 90], [5, 90]]
_LIFT_RIGHT_FRONT_COORDS = [[-15, 95], [-15, 75], [5, 90], [5, 90]]
# 揺さぶり：左右の脚の高さを変えて体を傾ける。転ばないよう幅は控えめ。
_LEAN_LEFT_COORDS = [[-15, 87], [-15, 99], [5, 82], [5, 94]]
_LEAN_RIGHT_COORDS = [[-15, 99], [-15, 87], [5, 94], [5, 82]]

# 頭の角度 [yaw, roll, pitch]
_HEAD_SHAKE = [[40, 0, 0], [-40, 0, 0]]
_HEAD_BARK = [[0, 0, 25], [0, 0, 0]]
_BARKS = ("single_bark_1", "single_bark_2", "growl_1", "growl_2")
_ANGRY = "angry"


class RampageDevice(AngryDevice, Protocol):
    def speak_block(self, name: str, volume: int = 100) -> bool | None:
        ...


def _build_leg_patterns(dog: AngryDevice) -> list[list[list[float]]]:
    """その場で暴れる脚の動きの候補。移動系の動作（forward・trot・turn）は使わない。"""
    angles = dog.legs_angle_calculation
    stand = angles(_STAND_COORDS)
    crouch = angles(CROUCH_COORDS)
    lunge = angles(LUNGE_COORDS)
    lift_left = angles(_LIFT_LEFT_FRONT_COORDS)
    lift_right = angles(_LIFT_RIGHT_FRONT_COORDS)
    lean_left = angles(_LEAN_LEFT_COORDS)
    lean_right = angles(_LEAN_RIGHT_COORDS)
    return [
        [lunge, crouch, lunge, crouch],  # 突進するように前のめりを2回
        [lift_left, stand, lift_right, stand],  # 前脚で足踏み
        [lean_left, lean_right, lean_left, lean_right, stand],  # 左右に揺さぶる
    ]


def rampage(
    dog: RampageDevice,
    stop_event: Event,
    *,
    bark_interval_seconds: tuple[float, float] = (0.4, 0.8),
    angry_interval_seconds: tuple[float, float] = (3.0, 5.0),
    legs_speed: int = 95,
    head_speed: int = 95,
    tail_speed: int = 100,
    tail_wags_per_batch: int = 5,
    volume: int = 100,
    poll_interval_seconds: float = 0.05,
    rng: random.Random | None = None,
    clock: Callable[[], float] = monotonic,
) -> None:
    """レベル3の動作：怒りのあまり、その場で暴れる（移動はしない）。

    ``stop_event`` がセットされるまでブロックして動作を続ける（約束事は ``wag_and_wander`` と同じ）。

    - 最初にLEDを赤の ``boom`` にして遠吠えし、鳴き終わってから2秒待って立ち上がる。
    - 脚：バッファが空になるたびに「前のめり2回」「前脚の足踏み」「左右の揺さぶり」からランダムに1つ積む。
    - 頭：空になるたびに左右へ激しく首を振る。吠えるときは首振りを打ち切って頭を上げ下げする。
    - 尾：空になるたびに ``wag_tail`` を補充して振り続ける。
    - 音：``bark_interval_seconds`` の間隔で吠え・うなりを鳴らし、
      ``angry_interval_seconds`` の間隔で、その回だけ ``angry`` に置き換える。
    - 終了時は ``stop_and_settle`` で止める。音は再生中なら最後まで鳴る。
    """
    require_interval("bark_interval_seconds", bark_interval_seconds)
    require_interval("angry_interval_seconds", angry_interval_seconds)
    require_percent("legs_speed", legs_speed)
    require_percent("head_speed", head_speed)
    require_percent("tail_speed", tail_speed)
    require_positive_count("tail_wags_per_batch", tail_wags_per_batch)
    require_percent("volume", volume)
    require_positive_seconds("poll_interval_seconds", poll_interval_seconds)

    chooser = rng if rng is not None else random.Random()

    try:
        if stop_event.is_set():
            return
        dog.rgb_strip.set_mode(**_LED)
        dog.speak_block("howling", volume)
        if stop_event.wait(_POST_HOWL_PAUSE_SECONDS):
            return
        leg_patterns: Sequence[list[list[float]]] = _build_leg_patterns(dog)
        dog.do_action("stand", speed=_STAND_SPEED)
        bark_timer = IntervalTimer(bark_interval_seconds, chooser, clock)
        angry_timer = IntervalTimer(angry_interval_seconds, chooser, clock, start_due=False)
        while not stop_event.is_set():
            if bark_timer.due():
                if angry_timer.due():
                    dog.speak(_ANGRY, volume)
                    angry_timer.restart()
                else:
                    dog.speak(chooser.choice(_BARKS), volume)
                # 頭のスレッドはpopしてから動くので、immediately=True で打ち切っても競合しない
                dog.head_move(_HEAD_BARK, immediately=True, speed=head_speed)
                bark_timer.restart()
            elif dog.is_head_done():
                dog.head_move(_HEAD_SHAKE, immediately=False, speed=head_speed)
            if dog.is_legs_done():
                dog.legs_move(chooser.choice(leg_patterns), immediately=False, speed=legs_speed)
            if dog.is_tail_done():
                dog.do_action("wag_tail", step_count=tail_wags_per_batch, speed=tail_speed)
            stop_event.wait(poll_interval_seconds)
    finally:
        stop_and_settle(dog)
