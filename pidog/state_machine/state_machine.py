from event_queue.events import (
    ActiveEvent,
    IdlingEvent,
    StateMachineEvent,
    StopEvent,
)

from .state import (
    Level0State,
    Level1State,
    Level2State,
    Level3State,
    State,
    StopState,
)


class StateMachine:
    _IDLE_TRANSITIONS: dict[type[State], type[State]] = {
        Level0State: Level1State,
        Level1State: Level2State,
        Level2State: Level3State,
        Level3State: Level3State,
        StopState: StopState,
    }

    def __init__(self) -> None:
        self._current_state: State = Level0State()

    @property
    def current_state(self) -> State:
        return self._current_state

    def handle_event(self, event: StateMachineEvent) -> State:
        if not isinstance(event, (ActiveEvent, IdlingEvent, StopEvent)):
            raise TypeError(
                "event must be an ActiveEvent, IdlingEvent, or StopEvent"
            )

        if isinstance(event, StopEvent):
            if isinstance(self._current_state, StopState):
                self._current_state = Level0State()
            else:
                self._current_state = StopState()
        elif isinstance(self._current_state, StopState):
            pass
        elif isinstance(event, ActiveEvent):
            self._current_state = Level0State()
        else:
            next_state_type = self._IDLE_TRANSITIONS[type(self._current_state)]
            self._current_state = next_state_type()

        return self._current_state
