from event_queue.events import ActivityEvent, ActiveEvent, IdlingEvent

from .state import (
    InactivityState,
    Level0State,
    Level1State,
    Level2State,
    Level3State,
)


class StateMachine:
    _IDLE_TRANSITIONS: dict[type[InactivityState], type[InactivityState]] = {
        Level0State: Level1State,
        Level1State: Level2State,
        Level2State: Level3State,
        Level3State: Level3State,
    }

    def __init__(self) -> None:
        self._current_state: InactivityState = Level0State()

    @property
    def current_state(self) -> InactivityState:
        return self._current_state

    def handle_event(self, event: ActivityEvent) -> InactivityState:
        if isinstance(event, ActiveEvent):
            self._current_state = Level0State()
        elif isinstance(event, IdlingEvent):
            next_state_type = self._IDLE_TRANSITIONS[type(self._current_state)]
            self._current_state = next_state_type()
        else:
            raise TypeError("event must be an ActiveEvent or IdlingEvent")

        return self._current_state
