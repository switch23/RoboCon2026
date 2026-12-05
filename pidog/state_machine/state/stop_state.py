from threading import Event

from moves import AngryDevice, stop_and_sit

from .base import State


class StopState(State):
    def run(self, dog: AngryDevice, stop_event: Event) -> None:
        stop_and_sit(dog, stop_event)
