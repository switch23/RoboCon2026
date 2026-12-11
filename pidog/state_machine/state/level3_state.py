from threading import Event

from moves import rampage
from moves.level3_rampage import RampageDevice

from .base import InactivityState


class Level3State(InactivityState):
    level = 3

    def run(self, dog: RampageDevice, stop_event: Event) -> None:
        rampage(dog, stop_event)
