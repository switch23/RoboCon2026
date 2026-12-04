import random
from threading import Event
from time import monotonic
from typing import Callable

from ._common import (
    CROUCH_COORDS,
    MILD_LUNGE_COORDS,
    AngryDevice,
    IntervalTimer,
    require_interval,
    require_percent,
    require_positive_count,
    require_positive_seconds,
    stop_and_settle,
)

# 電源への負荷を抑えるため、速度・動きの幅を控えめにし、脚と頭・尾を交互に動かしている
# （実機で、多数のサーボを一度に速く大きく動かして電圧降下でシャットダウンした）。
_STAND_SPEED = 60
_LED = {"style": "boom", "color": "red", "bps": 3, "brightness": 1}

# 脚先の座標 [前後, 高さ]（左前・右前・左後・右後）。立ち姿勢は actions_dictionary の stand と同じ。
_STAND_COORDS = [[-15, 95], [-15, 95], [5, 90], [5, 90]]
# 足踏み：前脚を片方ずつ少し持ち上げる（高さを縮める）。
_LIFT_LEFT_FRONT_COORDS = [[-15, 83], [-15, 95], [5, 90], [5, 90]]
_LIFT_RIGHT_FRONT_COORDS = [[-15, 95], [-15, 83], [5, 90], [5, 90]]
# 揺さぶり：左右の脚の高さを少し変えて体を傾ける。
_LEAN_LEFT_COORDS = [[-15, 90], [-15, 98], [5, 85], [5, 93]]
_LEAN_RIGHT_COORDS = [[-15, 98], [-15, 90], [5, 93], [5, 85]]

# 頭の角度 [yaw, roll, pitch]
_HEAD_SHAKE = [[30, 0, 0], [-30, 0, 0], [0, 0, 0]]
_HEAD_BARK = [[0, 0, 20], [0, 0, 0]]
_BARKS = ("single_bark_1", "single_bark_2", "growl_1", "growl_2")
_ANGRY = "angry"


def _build_leg_patterns(dog: AngryDevice) -> list[list[list[float]]]:
    """その場で暴れる脚の動きの候補。移動系の動作（forward・trot・turn）は使わない。"""
    angles = dog.legs_angle_calculation
    stand = angles(_STAND_COORDS)
    crouch = angles(CROUCH_COORDS)
    lunge = angles(MILD_LUNGE_COORDS)
    lift_left = angles(_LIFT_LEFT_FRONT_COORDS)
    lift_right = angles(_LIFT_RIGHT_FRONT_COORDS)
    lean_left = angles(_LEAN_LEFT_COORDS)
    lean_right = angles(_LEAN_RIGHT_COORDS)
    return [
        [lunge, crouch, lunge, crouch, stand],  # 突進するように前のめりを2回
        [lift_left, stand, lift_right, stand],  # 前脚で足踏み
        [lean_left, lean_right, lean_left, lean_right, stand],  # 左右に揺さぶる
    ]


def rampage(
    dog: AngryDevice,
    stop_event: Event,
    *,
    bark_interval_seconds: tuple[float, float] = (1.0, 2.0),
    angry_interval_seconds: tuple[float, float] = (4.0, 6.0),
    legs_speed: int = 60,
    head_speed: int = 65,
    tail_speed: int = 80,
    tail_wags_per_batch: int = 2,
    volume: int = 100,
    poll_interval_seconds: float = 0.05,
    rng: random.Random | None = None,
    clock: Callable[[], float] = monotonic,
) -> None:
    """レベル3の動作：怒りのあまり、その場で暴れる（移動はしない）。

    ``stop_event`` がセットされるまでブロックして動作を続ける（約束事は ``wag_and_wander`` と同じ）。

    - 最初にLEDを赤の ``boom`` にして立ち上がる。
    - 「脚の番」と「頭・尾の番」を交互に繰り返す。前の番の動きが終わってから次を積むので、
      脚と頭・尾が同時に動くことはない（サーボの電流が一度に集中しないようにするため）。
      - 脚の番：「前のめり2回」「前脚の足踏み」「左右の揺さぶり」からランダムに1つ積む。
      - 頭・尾の番：吠える時刻（``bark_interval_seconds``）になっていれば、吠え・うなりを鳴らして頭を上げ下げする。
        そうでなければ左右に首を振る。どちらも尾を ``tail_wags_per_batch`` 回振る。
        ``angry_interval_seconds`` の間隔で、吠えをその回だけ ``angry`` に置き換える。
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
        leg_patterns = _build_leg_patterns(dog)
        dog.rgb_strip.set_mode(**_LED)
        dog.do_action("stand", speed=_STAND_SPEED)
        bark_timer = IntervalTimer(bark_interval_seconds, chooser, clock)
        angry_timer = IntervalTimer(angry_interval_seconds, chooser, clock, start_due=False)
        legs_turn = True
        while not stop_event.is_set():
            all_done = dog.is_legs_done() and dog.is_head_done() and dog.is_tail_done()
            if all_done and legs_turn:
                dog.legs_move(chooser.choice(leg_patterns), immediately=False, speed=legs_speed)
                legs_turn = False
            elif all_done:
                if bark_timer.due():
                    if angry_timer.due():
                        dog.speak(_ANGRY, volume)
                        angry_timer.restart()
                    else:
                        dog.speak(chooser.choice(_BARKS), volume)
                    dog.head_move(_HEAD_BARK, immediately=False, speed=head_speed)
                    bark_timer.restart()
                else:
                    dog.head_move(_HEAD_SHAKE, immediately=False, speed=head_speed)
                dog.do_action("wag_tail", step_count=tail_wags_per_batch, speed=tail_speed)
                legs_turn = True
            stop_event.wait(poll_interval_seconds)
    finally:
        stop_and_settle(dog)
