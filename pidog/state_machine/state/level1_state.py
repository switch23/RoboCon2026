from threading import Event

from moves import AngryDevice, start_barking

from .base import InactivityState


class Level1State(InactivityState):
    level = 1

    def run(self, dog: AngryDevice, stop_event: Event) -> None:
        start_barking(dog, stop_event)
