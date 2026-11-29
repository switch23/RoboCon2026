from threading import Event

from event_queue import EventQueue
from polling import PollingLoop
from state_machine import StateMachine


def main() -> None:
    event_queue = EventQueue()
    state_machine = StateMachine()

    def report_state(state) -> None:
        print(f"Current state: Level{state.level}")

    poller = PollingLoop(
        event_queue=event_queue,
        state_machine=state_machine,
        on_state=report_state,
    )
    stop_event = Event()

    try:
        print("Waiting for activity events. Press Ctrl+C to stop.")
        poller.run(stop_event)
    except KeyboardInterrupt:
        stop_event.set()


if __name__ == "__main__":
    main()
