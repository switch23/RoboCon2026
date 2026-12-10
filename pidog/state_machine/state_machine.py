from typing import Mapping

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
    # 次のレベルへ進むのに必要なIdlingEventの数。指定がなければ1回で進む。
    _DEFAULT_IDLING_EVENTS_TO_ADVANCE: dict[type[State], int] = {
        Level0State: 1,
        Level1State: 1,
        Level2State: 1,
    }

    def __init__(
        self,
        idling_events_to_advance: Mapping[type[State], int] | None = None,
    ) -> None:
        counts = dict(self._DEFAULT_IDLING_EVENTS_TO_ADVANCE)
        if idling_events_to_advance is not None:
            unknown = set(idling_events_to_advance) - set(counts)
            if unknown:
                names = ", ".join(sorted(state.__name__ for state in unknown))
                raise ValueError(
                    f"idling_events_to_advance has no entry to configure for: {names}"
                )
            counts.update(idling_events_to_advance)
        for state_type, count in counts.items():
            if type(count) is not int or count < 1:
                raise ValueError(
                    f"idling_events_to_advance[{state_type.__name__}] "
                    "must be an integer of at least 1"
                )

        self._idling_events_to_advance = counts
        self._idling_event_count = 0
        self._current_state: State = StopState()

    @property
    def current_state(self) -> State:
        return self._current_state

    def handle_event(self, event: StateMachineEvent) -> State:
        if not isinstance(event, (ActiveEvent, IdlingEvent, StopEvent)):
            raise TypeError(
                "event must be an ActiveEvent, IdlingEvent, or StopEvent"
            )

        if isinstance(event, StopEvent):
            self._idling_event_count = 0
            if isinstance(self._current_state, StopState):
                self._current_state = Level0State()
            else:
                self._current_state = StopState()
        elif isinstance(self._current_state, StopState):
            pass
        elif isinstance(event, ActiveEvent):
            self._idling_event_count = 0
            self._current_state = Level0State()
        else:
            self._handle_idling_event()

        return self._current_state

    def _handle_idling_event(self) -> None:
        current_type = type(self._current_state)
        required = self._idling_events_to_advance.get(current_type)
        if required is None:
            # Level3: これ以上進まない
            return

        self._idling_event_count += 1
        if self._idling_event_count >= required:
            self._idling_event_count = 0
            self._current_state = self._IDLE_TRANSITIONS[current_type]()
