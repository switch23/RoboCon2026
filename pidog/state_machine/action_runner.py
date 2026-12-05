from threading import Event, Thread

from moves import AngryDevice

from .state import State


class StateActionRunner:
    def __init__(self, dog: AngryDevice) -> None:
        self._dog = dog
        self._active_state_type: type[State] | None = None
        self._move_thread: Thread | None = None
        self._move_stop_event: Event | None = None

    def activate(self, state: State) -> None:
        if type(state) is self._active_state_type:
            return

        self._stop_active_move()
        move_stop_event = Event()
        move_thread = Thread(
            target=state.run,
            args=(self._dog, move_stop_event),
            daemon=True,
        )
        move_thread.start()

        self._active_state_type = type(state)
        self._move_thread = move_thread
        self._move_stop_event = move_stop_event

    def close(self) -> None:
        self._stop_active_move()

    def _stop_active_move(self) -> None:
        if self._move_stop_event is not None:
            self._move_stop_event.set()
        if self._move_thread is not None:
            self._move_thread.join()

        self._active_state_type = None
        self._move_thread = None
        self._move_stop_event = None
