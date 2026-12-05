from threading import Event, Lock, Thread
from time import monotonic

from event_queue import EventQueue, IdlingEvent, TouchStopEventProducer
from pidog import Pidog
from polling import PollingLoop
from sensor import DualTouchSensor
from state_machine import StateActionRunner, StateMachine
from state_machine.state import State, StopState

IDLE_TRANSITION_INTERVAL_SECONDS = 10.0
SCHEDULER_POLL_SECONDS = 0.1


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
    shutdown_event = Event()
    state_lock = Lock()
    current_state: State = state_machine.current_state

    def report_state(state: State) -> None:
        nonlocal current_state
        with state_lock:
            current_state = state
        print(f"Current state: {type(state).__name__}")
        action_runner.activate(state)

    def enqueue_idling_events() -> None:
        next_event_at: float | None = None
        try:
            while not shutdown_event.is_set():
                with state_lock:
                    is_stopped = isinstance(current_state, StopState)

                if is_stopped:
                    next_event_at = None
                    shutdown_event.wait(SCHEDULER_POLL_SECONDS)
                    continue

                now = monotonic()
                if next_event_at is None:
                    next_event_at = now + IDLE_TRANSITION_INTERVAL_SECONDS

                remaining = next_event_at - now
                if remaining > 0:
                    shutdown_event.wait(min(remaining, SCHEDULER_POLL_SECONDS))
                    continue

                with state_lock:
                    if not isinstance(current_state, StopState):
                        event_queue.enqueue(IdlingEvent())
                next_event_at = monotonic() + IDLE_TRANSITION_INTERVAL_SECONDS
        finally:
            shutdown_event.set()

    poller = PollingLoop(
        event_queue=event_queue,
        state_machine=state_machine,
        on_state=report_state,
    )
    touch_thread = Thread(
        target=touch_producer.run,
        args=(shutdown_event,),
        daemon=True,
    )
    idling_thread = Thread(
        target=enqueue_idling_events,
        daemon=True,
    )

    try:
        print(
            "Touch the head to leave the initial StopState. "
            "IdlingEvent is queued every 10 seconds; touch again to stop/resume. "
            "Press Ctrl+C to quit."
        )
        touch_thread.start()
        idling_thread.start()
        poller.run(shutdown_event)
    except KeyboardInterrupt:
        shutdown_event.set()
    finally:
        shutdown_event.set()
        if touch_thread.is_alive():
            touch_thread.join()
        if idling_thread.is_alive():
            idling_thread.join()
        action_runner.close()
        dog.close()


if __name__ == "__main__":
    main()
