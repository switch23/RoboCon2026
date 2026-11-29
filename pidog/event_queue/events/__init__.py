from .active_event import ActiveEvent
from .idling_event import IdlingEvent

ActivityEvent = ActiveEvent | IdlingEvent

__all__ = ["ActiveEvent", "ActivityEvent", "IdlingEvent"]
