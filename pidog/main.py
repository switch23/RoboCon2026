import os
from threading import Event, Thread

from event_queue import EventQueue, TouchStopEventProducer
from event_queue.api_event_poller import ApiEventPoller
from pidog import Pidog
from polling import PollingLoop
from state_machine import StateActionRunner, StateMachine
from state_machine.state import State
from sensor import DualTouchSensor

EVENT_API_BASE_URL = os.environ.get(
    "PIDOG_EVENT_API_BASE_URL",
    "http://localhost:8000",
)


def main() -> None:
    dog = Pidog()
    event_queue = EventQueue()
    state_machine = StateMachine()
    action_runner = StateActionRunner(dog)
    action_runner.activate(state_machine.current_state)
    touch_producer = TouchStopEventProducer(
        touch_sensor=DualTouchSensor(dog),
        event_queue=event_queue,
    )

    def report_state(state: State) -> None:
        print(f"Current state: {type(state).__name__}")
        action_runner.activate(state)

    api_event_poller = ApiEventPoller(
        event_queue=event_queue,
        api_base_url=EVENT_API_BASE_URL,
    )
    poller = PollingLoop(
        event_queue=event_queue,
        state_machine=state_machine,
        on_state=report_state,
        api_event_poller=api_event_poller,
    )
    stop_event = Event()
    touch_thread = Thread(
        target=touch_producer.run,
        args=(stop_event,),
        daemon=True,
    )

    try:
        print("Touch PiDog's head to resume from StopState or stop again. Press Ctrl+C to quit.")
        touch_thread.start()
        poller.run(stop_event)
    except KeyboardInterrupt:
        stop_event.set()
    finally:
        stop_event.set()
        if touch_thread.is_alive():
            touch_thread.join()
        action_runner.close()
        dog.close()


if __name__ == "__main__":
    main()
