from .active_event import ActiveEvent
from .idling_event import IdlingEvent
from .stop_event import StopEvent

ActivityEvent = ActiveEvent | IdlingEvent
StateMachineEvent = ActivityEvent | StopEvent

__all__ = [
    "ActiveEvent",
    "ActivityEvent",
    "IdlingEvent",
    "StateMachineEvent",
    "StopEvent",
]
