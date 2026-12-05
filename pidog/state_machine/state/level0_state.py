from threading import Event

from moves import WanderDevice, wag_and_wander

from .base import InactivityState


class Level0State(InactivityState):
    level = 0

    def run(self, dog: WanderDevice, stop_event: Event) -> None:
        wag_and_wander(dog, stop_event)
