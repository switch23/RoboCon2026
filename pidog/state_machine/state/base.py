from typing import ClassVar


class State:
    pass


class InactivityState(State):
    level: ClassVar[int]
