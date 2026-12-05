from threading import Event

from moves import AngryDevice, rampage

from .base import InactivityState


class Level3State(InactivityState):
    level = 3

    def run(self, dog: AngryDevice, stop_event: Event) -> None:
        rampage(dog, stop_event)
