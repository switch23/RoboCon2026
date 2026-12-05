from threading import Event

from moves import AngryDevice, bark_fiercely

from .base import InactivityState


class Level2State(InactivityState):
    level = 2

    def run(self, dog: AngryDevice, stop_event: Event) -> None:
        bark_fiercely(dog, stop_event)
