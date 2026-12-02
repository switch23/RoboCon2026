"""動作関数で共通に使う Protocol・停止処理・引数検証。"""

import random
from math import isfinite
from time import monotonic, sleep
from typing import Callable, Protocol, Sequence


class LedStrip(Protocol):
    def set_mode(
        self,
        style: str = "breath",
        color: str = "white",
        bps: float = 1,
        brightness: float = 1,
    ) -> None:
        ...


class MoveDevice(Protocol):
    """全動作で使う、SunFounder ``Pidog`` のメソッドの一部。"""

    leg_current_angles: Sequence[float]
    rgb_strip: LedStrip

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


class AngryDevice(MoveDevice, Protocol):
    """怒り動作（レベル1〜3）で追加に使うメソッド。"""

    def head_move(
        self,
        target_yrps: Sequence[Sequence[float]],
        immediately: bool = True,
        speed: int = 50,
    ) -> None:
        ...

    def is_head_done(self) -> bool:
        ...

    def speak(self, name: str, volume: int = 100) -> None:
        ...

    def legs_angle_calculation(self, coords: Sequence[Sequence[float]]) -> list[float]:
        ...


_SETTLE_SPEED = 100
_SETTLE_TIMEOUT_SECONDS = 2.0
_SETTLE_POLL_SECONDS = 0.005


def stop_and_settle(dog: MoveDevice) -> None:
    """動作を止め、脚スレッドが移動中のフレームを終えるまで待つ。

    SunFounderの脚スレッドは「先頭フレームをコピー → 移動 → 先頭をpop」の順に処理する。
    そのため移動中に ``body_stop()`` しても移動中のフレームは止まらず、``body_stop()`` は
    すぐに戻ってしまう。直後に積んだフレーム（``close()`` の伏せなど）は、移動が終わったときの
    popで捨てられる。これを防ぐため、現在角度へのフレーム（実際には動かない）を1つ積み、
    バッファが空になるまで待つ。こうすると、移動中のフレームが終わったことを保証できる。
    頭と尾のスレッドはpopしてから移動するので、``body_stop()`` だけで止まる。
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


def require_positive_count(name: str, value: int) -> None:
    if value < 1:
        raise ValueError(f"{name} must be at least 1")


def require_percent(name: str, value: float) -> None:
    """速度・音量など 0〜100 の値を検証する。"""
    if not 0 <= value <= 100:
        raise ValueError(f"{name} must be between 0 and 100")


def require_positive_seconds(name: str, value: float) -> None:
    if not isfinite(value) or value <= 0:
        raise ValueError(f"{name} must be finite and greater than zero")


def require_interval(name: str, interval: tuple[float, float]) -> None:
    """``(最小秒, 最大秒)`` の組を検証する。"""
    low, high = interval
    require_positive_seconds(f"{name}[0]", low)
    require_positive_seconds(f"{name}[1]", high)
    if low > high:
        raise ValueError(f"{name} must be (min, max) with min <= max")


def require_probability(name: str, value: float) -> None:
    if not 0 <= value <= 1:
        raise ValueError(f"{name} must be between 0 and 1")


class IntervalTimer:
    """``(最小秒, 最大秒)`` の範囲でランダムな間隔をおいて ``due()`` が真になるタイマー。

    ブロックしないので、動作ループの中で毎回 ``due()`` を確認し、実行したら ``restart()`` する。
    最初は開始直後に ``due()`` が真になる（``start_due=False`` なら1間隔待つ）。
    """

    def __init__(
        self,
        interval: tuple[float, float],
        rng: random.Random,
        clock: Callable[[], float],
        *,
        start_due: bool = True,
    ) -> None:
        self._interval = interval
        self._rng = rng
        self._clock = clock
        self._next = clock()
        if not start_due:
            self.restart()

    def due(self) -> bool:
        return self._clock() >= self._next

    def restart(self) -> None:
        self._next = self._clock() + self._rng.uniform(*self._interval)


# 脚先の座標 [前後, 高さ]（左前・右前・左後・右後）。``legs_angle_calculation`` で角度に変換する。
# 構えと前のめりは ``preset_actions.bark_action`` の f2・f1 と同じ。
CROUCH_COORDS = [[-20, 90], [-20, 90], [0, 90], [0, 90]]
LUNGE_COORDS = [[0, 100], [0, 100], [30, 90], [30, 90]]
# 前のめりを構えとの中間にとどめた控えめ版。LUNGE_COORDS のままだと多数のサーボが一度に大きく動き、
# 電圧降下でシャットダウンしたことがある（README「落とし穴」参照）。
MILD_LUNGE_COORDS = [[-10, 95], [-10, 95], [15, 90], [15, 90]]
