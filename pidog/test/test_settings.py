import unittest

from settings import (
    DEFAULT_EVENT_API_BASE_URL,
    DEFAULT_IDLING_INTERVAL_SECONDS,
    read_event_api_base_url,
    read_idling_interval_seconds,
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


class TestIdlingInterval(unittest.TestCase):
    def test_default_when_unset(self) -> None:
        self.assertEqual(
            read_idling_interval_seconds({}), DEFAULT_IDLING_INTERVAL_SECONDS
        )

    def test_reads_value(self) -> None:
        env = {"PIDOG_IDLING_INTERVAL_SECONDS": "3.5"}
        self.assertEqual(read_idling_interval_seconds(env), 3.5)

    def test_rejects_invalid_values(self) -> None:
        for raw in ["abc", "0", "-1", "nan", "inf"]:
            with self.subTest(raw=raw):
                with self.assertRaises(ValueError):
                    read_idling_interval_seconds({"PIDOG_IDLING_INTERVAL_SECONDS": raw})


if __name__ == "__main__":
    unittest.main()
