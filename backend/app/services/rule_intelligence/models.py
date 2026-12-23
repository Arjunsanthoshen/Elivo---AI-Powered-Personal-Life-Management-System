"""Local analysis results. Evidence is always taken from an extracted page."""
from dataclasses import dataclass, field

ENGINE_VERSION = "1.2"


@dataclass(frozen=True)
class Source:
    page_number: int
    evidence: str
    method: str


@dataclass(frozen=True)
class Classification:
    document_type: str
    confidence: float
    sources: tuple[Source, ...]
    scores: dict[str, int]
    subtype: str | None = None
    subtype_confidence: float | None = None
    subtype_sources: tuple[Source, ...] = ()
    subtype_scores: dict[str, int] = field(default_factory=dict)

    @property
    def effective_type(self) -> str:
        return self.subtype or self.document_type


@dataclass(frozen=True)
class Field:
    field_name: str
    field_value: str
    normalized_value: str | None
    confidence: float
    sources: tuple[Source, ...]
    qualifier: str | None = None
    note: str | None = None
    currency: str | None = None


@dataclass(frozen=True)
class Conflict:
    field_name: str
    qualifier: str | None
    candidates: tuple[Field, ...]


@dataclass(frozen=True)
class Analysis:
    classification: Classification
    fields: tuple[Field, ...]
    conflicts: tuple[Conflict, ...]
    engine_version: str = ENGINE_VERSION
