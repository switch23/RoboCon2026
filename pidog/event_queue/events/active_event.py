from dataclasses import dataclass, field
from time import monotonic


@dataclass(frozen=True)
class ActiveEvent:
    occurred_at: float = field(default_factory=monotonic)
