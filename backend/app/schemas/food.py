from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

MealLabel = Literal["Breakfast", "Lunch", "Snack", "Dinner"]


class AnalyzedFoodItem(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    portion_description: str = Field(min_length=1, max_length=120)
    estimated_calories: float = Field(ge=0)


class FoodAnalysisPayload(BaseModel):
    items: list[AnalyzedFoodItem] = Field(default_factory=list)
    estimated_total_calories: float = Field(ge=0)
    confidence_note: str = Field(min_length=1, max_length=300)


class FoodAnalyzeResponse(BaseModel):
    items: list[AnalyzedFoodItem]
    estimated_total_calories: float
    confidence_note: str
    image_storage_path: str | None = None
    signed_url: str | None = None


class FoodLogCreateRequest(BaseModel):
    food_description: str = Field(min_length=1, max_length=500)
    portion_description: str | None = Field(default=None, max_length=500)
    estimated_calories: float = Field(ge=0)
    corrected_calories: float | None = Field(default=None, ge=0)
    image_storage_path: str | None = None
    logged_at: datetime | None = None


class FoodLogUpdateRequest(BaseModel):
    food_description: str | None = Field(default=None, min_length=1, max_length=500)
    portion_description: str | None = Field(default=None, max_length=500)
    corrected_calories: float | None = Field(default=None, ge=0)
    logged_at: datetime | None = None


class FoodLogOut(BaseModel):
    id: str
    owner_user_id: str
    image_storage_path: str | None = None
    signed_url: str | None = None
    food_description: str
    portion_description: str | None = None
    estimated_calories: float
    corrected_calories: float | None = None
    effective_calories: float
    meal_type: MealLabel
    logged_at: datetime
    created_at: datetime | None = None


class FoodLogListResponse(BaseModel):
    date: date
    tz_offset: str
    daily_total_calories: float
    logs: list[FoodLogOut]
