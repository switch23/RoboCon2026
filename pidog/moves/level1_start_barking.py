import random
from threading import Event
from time import monotonic
from typing import Callable

from ._common import (
    AngryDevice,
    IntervalTimer,
    require_interval,
    require_percent,
    require_positive_seconds,
    require_probability,
    stop_and_settle,
)

_STAND_SPEED = 80
# 色名はSunFounderの rgb_strip.COLORS にあるものだけ使える（orangeはない）ので、16進で指定する。
_LED = {"style": "breath", "color": "#ff8000", "bps": 1, "brightness": 0.8}
# 頭の角度 [yaw, roll, pitch]。少し下げて正面を睨む。
_HEAD_GLARE = [0, 0, -10]
_HEAD_BARK = [[0, 0, 15], _HEAD_GLARE]
_HEAD_GROWL = [[0, 0, -18], _HEAD_GLARE]
_GROWLS = ("growl_1", "growl_2")
_BARK = "single_bark_1"


def start_barking(
    dog: AngryDevice,
    stop_event: Event,
    *,
    bark_interval_seconds: tuple[float, float] = (3.0, 5.0),
    bark_probability: float = 0.3,
    head_speed: int = 80,
    volume: int = 80,
    poll_interval_seconds: float = 0.05,
    rng: random.Random | None = None,
    clock: Callable[[], float] = monotonic,
) -> None:
    """レベル1の動作：ちょい怒りで、その場でうなり、たまに吠え始める。

    ``stop_event`` がセットされるまでブロックして動作を続ける（約束事は ``wag_and_wander`` と同じ）。

    - 最初にLEDをオレンジの呼吸にし、立ち上がって頭を少し下げ、正面を睨む。移動せず、尾も振らない。
    - ``bark_interval_seconds`` の範囲のランダムな間隔で、うなる（``growl_1/2``）か、
      ``bark_probability`` の確率で吠える（``single_bark_1``）。吠えるときは頭を上げ下げし、
      うなるときは頭をぐっと下げる。頭が前の動きを終えていなければ次の回まで待つ。
    - 終了時は ``stop_and_settle`` で止める。音は再生中なら最後まで鳴る。
    """
    require_interval("bark_interval_seconds", bark_interval_seconds)
    require_probability("bark_probability", bark_probability)
    require_percent("head_speed", head_speed)
    require_percent("volume", volume)
    require_positive_seconds("poll_interval_seconds", poll_interval_seconds)

    chooser = rng if rng is not None else random.Random()

    try:
        if stop_event.is_set():
            return
        dog.rgb_strip.set_mode(**_LED)
        dog.do_action("stand", speed=_STAND_SPEED)
        dog.head_move([_HEAD_GLARE], immediately=False, speed=head_speed)
        bark_timer = IntervalTimer(bark_interval_seconds, chooser, clock)
        while not stop_event.is_set():
            if bark_timer.due() and dog.is_head_done():
                if chooser.random() < bark_probability:
                    dog.speak(_BARK, volume)
                    dog.head_move(_HEAD_BARK, immediately=False, speed=head_speed)
                else:
                    dog.speak(chooser.choice(_GROWLS), volume)
                    dog.head_move(_HEAD_GROWL, immediately=False, speed=head_speed)
                bark_timer.restart()
            stop_event.wait(poll_interval_seconds)
    finally:
        stop_and_settle(dog)
