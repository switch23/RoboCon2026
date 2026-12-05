from abc import ABC, abstractmethod
from threading import Event
from typing import ClassVar

from moves import AngryDevice


class State(ABC):
    @abstractmethod
    def run(self, dog: AngryDevice, stop_event: Event) -> None:
        ...


class InactivityState(State):
    level: ClassVar[int]
