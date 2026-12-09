import logging
from threading import Event, Thread

from event_queue import EventQueue, TouchStopEventProducer
from event_queue.api_event_poller import ApiEventPoller
from pidog import Pidog
from polling import PollingLoop
from state_machine import StateActionRunner, StateMachine
from state_machine.state import State
from sensor import DualTouchSensor
from state_machine.state import Level0State, Level1State, Level2State
from settings import (
    IDLING_TICK_SECONDS,
    read_event_api_base_url,
    read_idling_event_counts,
)

def main() -> None:
    logging.basicConfig(level=logging.INFO)
    event_api_base_url = read_event_api_base_url()
    level0_events, level1_events, level2_events = read_idling_event_counts()
    print(f"Event API: {event_api_base_url}")
    print(
        f"Idling events to advance (tick {IDLING_TICK_SECONDS}s): "
        f"Level0={level0_events}, Level1={level1_events}, Level2={level2_events}"
    )

    dog = Pidog()
    event_queue = EventQueue()
    state_machine = StateMachine(
        idling_events_to_advance={
            Level0State: level0_events,
            Level1State: level1_events,
            Level2State: level2_events,
        }
    )
    action_runner = StateActionRunner(dog)
    action_runner.activate(state_machine.current_state)
    touch_producer = TouchStopEventProducer(
        touch_sensor=DualTouchSensor(dog),
        event_queue=event_queue,
    )

    last_reported_state_type: type[State] | None = None

    def report_state(state: State) -> None:
        nonlocal last_reported_state_type
        if type(state) is not last_reported_state_type:
            print(f"Current state: {type(state).__name__}")
            last_reported_state_type = type(state)
        action_runner.activate(state)

    api_event_poller = ApiEventPoller(
        event_queue=event_queue,
        api_base_url=event_api_base_url,
        idling_interval_seconds=IDLING_TICK_SECONDS,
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
