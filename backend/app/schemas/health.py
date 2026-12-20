from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

ReviewStatus = Literal["pending", "verified", "dismissed"]
ProcessingStatus = Literal["uploaded", "processing", "completed", "failed"]
OverallReportStatus = Literal["pending", "verified", "processing", "failed"]

NON_DIAGNOSTIC_DISCLAIMER = "For tracking and informational use only — not a medical diagnosis."


class ExtractedMeasurementItem(BaseModel):
    measurement_name: str = Field(min_length=1, max_length=160)
    numeric_value: float | None = None
    text_value: str | None = None
    unit: str | None = Field(default=None, max_length=40)
    measured_on: date | None = None


class ExtractionPayload(BaseModel):
    measurements: list[ExtractedMeasurementItem] = Field(default_factory=list)


class HealthMeasurementOut(BaseModel):
    id: str
    owner_user_id: str
    source_document_id: str
    measurement_name: str
    numeric_value: float | None = None
    text_value: str | None = None
    unit: str | None = None
    measured_on: date | None = None
    review_status: ReviewStatus
    created_at: datetime | None = None


class HealthRecordSummary(BaseModel):
    id: str
    family_profile_id: str | None = None
    patient_name: str
    title: str
    document_type: str
    mime_type: str
    file_size_bytes: int
    processing_status: ProcessingStatus
    status: OverallReportStatus
    pending_count: int
    total_measurements: int
    record_date: str
    uploaded_at: datetime | None = None


class HealthRecordListResponse(BaseModel):
    records: list[HealthRecordSummary]


class HealthUploadResponse(BaseModel):
    id: str
    family_profile_id: str | None = None
    title: str
    document_type: str
    storage_path: str
    mime_type: str
    file_size_bytes: int
    processing_status: ProcessingStatus
    uploaded_at: datetime | None = None


class HealthRecordDetailResponse(BaseModel):
    id: str
    family_profile_id: str | None = None
    patient_name: str
    title: str
    document_type: str
    storage_path: str
    mime_type: str
    file_size_bytes: int
    processing_status: ProcessingStatus
    status: OverallReportStatus
    pending_count: int
    signed_url: str | None = None
    uploaded_at: datetime | None = None
    updated_at: datetime | None = None
    measurements: list[HealthMeasurementOut]


class MeasurementUpdateRequest(BaseModel):
    measurement_name: str | None = Field(default=None, min_length=1, max_length=160)
    numeric_value: float | None = None
    text_value: str | None = None
    unit: str | None = Field(default=None, max_length=40)
    measured_on: date | None = None
    review_status: ReviewStatus | None = None


class MeasurementUpdateResponse(BaseModel):
    measurement: HealthMeasurementOut
    pending_count: int


class BulkVerifyRequest(BaseModel):
    review_status: ReviewStatus = "verified"
    measurement_ids: list[str] | None = None


class BulkVerifyResponse(BaseModel):
    document_id: str
    updated_count: int
    pending_count: int
    measurements: list[HealthMeasurementOut]


class TrendMetricItem(BaseModel):
    measurement_name: str
    unit: str
    count: int


class TrendMetricsResponse(BaseModel):
    metrics: list[TrendMetricItem]


class TrendPointOut(BaseModel):
    id: str
    measured_on: date
    numeric_value: float
    unit: str
    review_status: ReviewStatus
    source_document_id: str


class HealthTrendsResponse(BaseModel):
    measurement_name: str
    unit: str
    family_profile_id: str | None = None
    disclaimer: str = NON_DIAGNOSTIC_DISCLAIMER
    points: list[TrendPointOut]


class ExportSummaryRequest(BaseModel):
    family_profile_id: str | None = None
    document_ids: list[str] | None = None
    measurement_names: list[str] | None = None


class ExportSummaryResponse(BaseModel):
    patient_name: str
    generated_at: datetime
    disclaimer: str = NON_DIAGNOSTIC_DISCLAIMER
    total_documents: int
    total_verified_measurements: int
    markdown_summary: str
    records: list[HealthRecordSummary]
    measurements: list[HealthMeasurementOut]


class CreateReminderRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    due_at: datetime
    notes: str | None = None


class CreateReminderResponse(BaseModel):
    id: str
    title: str
    due_at: datetime
    source_document_id: str
    family_profile_id: str | None = None
