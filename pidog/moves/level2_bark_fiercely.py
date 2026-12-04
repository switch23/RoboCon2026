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

# 電源への負荷を抑えるため、立ち上がりも吠えの動きも速度を控えめにしている
# （実機で、多数のサーボを一度に速く大きく動かして電圧降下でシャットダウンした）。
_STAND_SPEED = 60
_LED = {"style": "bark", "color": "red", "bps": 2, "brightness": 0.8}
# 頭の角度 [yaw, roll, pitch]。preset_actions.bark_action と同じく、吠えるときに上げて戻す。
_HEAD_FORWARD = [0, 0, 0]
_HEAD_BARK = [[0, 0, 20], _HEAD_FORWARD]
_BARKS = ("single_bark_1", "single_bark_2")
_ANGRY = "angry"


def bark_fiercely(
    dog: AngryDevice,
    stop_event: Event,
    *,
    bark_interval_seconds: tuple[float, float] = (1.5, 2.5),
    angry_every: int = 4,
    body_speed: int = 55,
    head_speed: int = 60,
    volume: int = 90,
    poll_interval_seconds: float = 0.05,
    rng: random.Random | None = None,
    clock: Callable[[], float] = monotonic,
) -> None:
    """レベル2の動作：怒って、構えた姿勢でしっかり吠え続ける。

    ``stop_event`` がセットされるまでブロックして動作を続ける（約束事は ``wag_and_wander`` と同じ）。

    - 最初にLEDを赤の ``bark`` にし、立ち上がってから低く構える（``bark_action`` の構え）。移動せず、尾も振らない。
    - ``bark_interval_seconds`` の範囲のランダムな間隔で吠える。1回の吠えは2段階に分けて積む：
      1. 音（``single_bark_1/2`` を交互、``angry_every`` 回に1回は ``angry``）と頭の上げ下げ
      2. 頭が終わってから、脚を前のめり → 構え
      頭と脚を同時に動かさず、前のめりも小さく・遅くして、サーボの電流が一度に集中しないようにしている
      （実機で電圧降下によるシャットダウンが起きたため）。
    - 脚・頭が前の動きを終えていなければ次の回まで待つ（動作が溜まらないように）。
    - 終了時は ``stop_and_settle`` で止める。音は再生中なら最後まで鳴る。
    """
    require_interval("bark_interval_seconds", bark_interval_seconds)
    require_positive_count("angry_every", angry_every)
    require_percent("body_speed", body_speed)
    require_percent("head_speed", head_speed)
    require_percent("volume", volume)
    require_positive_seconds("poll_interval_seconds", poll_interval_seconds)

    chooser = rng if rng is not None else random.Random()

    try:
        if stop_event.is_set():
            return
        crouch = dog.legs_angle_calculation(CROUCH_COORDS)
        lunge = dog.legs_angle_calculation(MILD_LUNGE_COORDS)
        dog.rgb_strip.set_mode(**_LED)
        dog.do_action("stand", speed=_STAND_SPEED)
        dog.legs_move([crouch], immediately=False, speed=body_speed)
        bark_timer = IntervalTimer(bark_interval_seconds, chooser, clock)
        bark_count = 0
        lunge_pending = False
        while not stop_event.is_set():
            # 2段階目：頭の上げ下げが終わってから脚を動かす（同じループでは動かさない）
            if lunge_pending and dog.is_head_done() and dog.is_legs_done():
                dog.legs_move([lunge, crouch], immediately=False, speed=body_speed)
                lunge_pending = False
            # 1段階目：音と頭。立ち上がり・構えや前回の前のめりが終わってから
            elif bark_timer.due() and dog.is_legs_done() and dog.is_head_done():
                bark_count += 1
                if bark_count % angry_every == 0:
                    sound = _ANGRY
                else:
                    sound = _BARKS[bark_count % len(_BARKS)]
                dog.speak(sound, volume)
                dog.head_move(_HEAD_BARK, immediately=False, speed=head_speed)
                lunge_pending = True
                bark_timer.restart()
            stop_event.wait(poll_interval_seconds)
    finally:
        stop_and_settle(dog)
