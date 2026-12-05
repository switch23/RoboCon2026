from threading import Event

from ._common import MoveDevice, require_percent, require_positive_seconds, stop_and_settle

_SIT_SPEED = 25
_POLL_INTERVAL_SECONDS = 0.05


def stop_and_sit(
    dog: MoveDevice,
    stop_event: Event,
    *,
    speed: int = _SIT_SPEED,
    poll_interval_seconds: float = _POLL_INTERVAL_SECONDS,
) -> None:
    """停止状態で座り、状態変更時には安全に動作を止める。"""
    require_percent("speed", speed)
    require_positive_seconds("poll_interval_seconds", poll_interval_seconds)

    if stop_event.is_set():
        return

    completed = False
    try:
        dog.do_action("sit", speed=speed)
        while not stop_event.is_set():
            if dog.is_legs_done():
                completed = True
                break
            stop_event.wait(poll_interval_seconds)
    finally:
        if not completed:
            stop_and_settle(dog)
