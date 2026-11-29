from dataclasses import dataclass, field
from time import monotonic


@dataclass(frozen=True)
class IdlingEvent:
    occurred_at: float = field(default_factory=monotonic)
