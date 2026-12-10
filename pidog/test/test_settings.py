import unittest

from settings import (
    DEFAULT_EVENT_API_BASE_URL,
    DEFAULT_IDLING_EVENTS,
    IDLING_EVENTS_ENV_NAMES,
    read_event_api_base_url,
    read_idling_event_counts,
)


class TestEventApiBaseUrl(unittest.TestCase):
    def test_uses_environment_value(self) -> None:
        env = {"PIDOG_EVENT_API_BASE_URL": " http://procyon.local:8000 "}
        self.assertEqual(read_event_api_base_url(env), "http://procyon.local:8000")

    def test_unset_falls_back_with_warning(self) -> None:
        with self.assertLogs("settings", level="WARNING"):
            self.assertEqual(read_event_api_base_url({}), DEFAULT_EVENT_API_BASE_URL)

    def test_blank_falls_back_with_warning(self) -> None:
        with self.assertLogs("settings", level="WARNING"):
            self.assertEqual(
                read_event_api_base_url({"PIDOG_EVENT_API_BASE_URL": "  "}),
                DEFAULT_EVENT_API_BASE_URL,
            )


class TestIdlingEventCounts(unittest.TestCase):
    def test_default_when_unset(self) -> None:
        self.assertEqual(
            read_idling_event_counts({}),
            (DEFAULT_IDLING_EVENTS, DEFAULT_IDLING_EVENTS, DEFAULT_IDLING_EVENTS),
        )

    def test_reads_each_level_independently(self) -> None:
        env = {
            "PIDOG_IDLING_EVENTS_LEVEL0": "2",
            "PIDOG_IDLING_EVENTS_LEVEL2": " 10 ",
        }
        self.assertEqual(
            read_idling_event_counts(env), (2, DEFAULT_IDLING_EVENTS, 10)
        )

    def test_blank_value_uses_default(self) -> None:
        env = {"PIDOG_IDLING_EVENTS_LEVEL1": "  "}
        self.assertEqual(
            read_idling_event_counts(env),
            (DEFAULT_IDLING_EVENTS, DEFAULT_IDLING_EVENTS, DEFAULT_IDLING_EVENTS),
        )

    def test_rejects_invalid_values(self) -> None:
        for raw in ["abc", "0", "-1", "1.5", "nan", "inf"]:
            for name in IDLING_EVENTS_ENV_NAMES:
                with self.subTest(name=name, raw=raw):
                    with self.assertRaises(ValueError):
                        read_idling_event_counts({name: raw})

    def test_warns_when_removed_interval_variable_is_set(self) -> None:
        with self.assertLogs("settings", level="WARNING"):
            read_idling_event_counts({"PIDOG_IDLING_INTERVAL_SECONDS": "5"})

    def test_does_not_warn_when_removed_variable_is_unset(self) -> None:
        with self.assertNoLogs("settings", level="WARNING"):
            read_idling_event_counts({})


if __name__ == "__main__":
    unittest.main()
