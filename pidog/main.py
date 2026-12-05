from threading import Event, Thread

from event_queue import EventQueue, TouchStopEventProducer
from pidog import Pidog
from polling import PollingLoop
from state_machine import StateActionRunner, StateMachine
from state_machine.state import State
from sensor import DualTouchSensor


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

    poller = PollingLoop(
        event_queue=event_queue,
        state_machine=state_machine,
        on_state=report_state,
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
