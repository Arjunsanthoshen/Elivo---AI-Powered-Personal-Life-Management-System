import logging
import re
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Any, cast

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from supabase import Client

from app.core.config import get_settings
from app.core.supabase import AuthenticatedUser, get_current_user, get_user_client
from app.schemas.food import (
    FoodAnalyzeResponse,
    FoodLogCreateRequest,
    FoodLogListResponse,
    FoodLogOut,
    FoodLogUpdateRequest,
    MealLabel,
)
from app.services.food_analysis import analyze_meal_with_gemini

router = APIRouter(prefix="/api/food", tags=["Food & Calorie Analysis"])
logger = logging.getLogger(__name__)

ALLOWED_IMAGE_MIME_TYPES = {"image/jpeg", "image/png", "image/webp"}


def _sanitize_filename(filename: str | None) -> str:
    base = (filename or "meal.jpg").split("/")[-1].split("\\")[-1]
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base).strip("._")
    return cleaned or "meal.jpg"


def _parse_tz_offset(tz_offset: str) -> timezone:
    raw = tz_offset.strip()
    if raw.upper() == "Z":
        return timezone.utc
    match = re.fullmatch(r"([+-])(\d{2}):(\d{2})", raw)
    if not match:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid tz_offset format. Expected '+HH:MM', '-HH:MM', or 'Z'.",
        )
    sign = 1 if match.group(1) == "+" else -1
    hours = int(match.group(2))
    minutes = int(match.group(3))
    if hours > 14 or minutes > 59:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid tz_offset range.",
        )
    return timezone(sign * timedelta(hours=hours, minutes=minutes))


def _derive_meal_type(logged_at: datetime, tz: timezone) -> MealLabel:
    local_dt = logged_at.astimezone(tz)
    hour = local_dt.hour
    if hour < 11:
        return "Breakfast"
    if hour < 16:
        return "Lunch"
    if hour < 19:
        return "Snack"
    return "Dinner"


def _create_signed_url(client: Client, storage_path: str | None) -> str | None:
    if not storage_path:
        return None
    settings = get_settings()
    try:
        signed_res = client.storage.from_(settings.supabase_food_bucket).create_signed_url(
            storage_path,
            300,
        )
        if isinstance(signed_res, dict):
            return signed_res.get("signedURL") or signed_res.get("signedUrl")
    except Exception:
        return None
    return None


def _to_food_log_out(client: Client, row: dict[str, Any], tz: timezone) -> FoodLogOut:
    est = float(row.get("estimated_calories") or 0)
    corr = float(row["corrected_calories"]) if row.get("corrected_calories") is not None else None
    effective = corr if corr is not None else est

    raw_logged = row.get("logged_at")
    logged_dt = (
        datetime.fromisoformat(str(raw_logged).replace("Z", "+00:00"))
        if raw_logged
        else datetime.now(timezone.utc)
    )
    if logged_dt.tzinfo is None:
        logged_dt = logged_dt.replace(tzinfo=timezone.utc)

    raw_storage = row.get("image_storage_path")
    storage_path = str(raw_storage) if raw_storage is not None else None
    raw_portion = row.get("portion_description")
    portion_desc = str(raw_portion) if raw_portion is not None else None
    raw_created = row.get("created_at")
    created_dt = (
        datetime.fromisoformat(str(raw_created).replace("Z", "+00:00"))
        if raw_created
        else None
    )

    return FoodLogOut(
        id=str(row["id"]),
        owner_user_id=str(row["owner_user_id"]),
        image_storage_path=storage_path,
        signed_url=_create_signed_url(client, storage_path),
        food_description=str(row["food_description"]),
        portion_description=portion_desc,
        estimated_calories=est,
        corrected_calories=corr,
        effective_calories=effective,
        meal_type=_derive_meal_type(logged_dt, tz),
        logged_at=logged_dt,
        created_at=created_dt,
    )


def _get_owned_log(client: Client, owner_user_id: str, log_id: str) -> dict[str, Any]:
    res = (
        client.table("food_logs")
        .select("*")
        .eq("id", log_id)
        .eq("owner_user_id", owner_user_id)
        .limit(1)
        .execute()
    )
    rows = cast(list[dict[str, Any]], res.data or [])
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Food log not found.",
        )
    return rows[0]


@router.post("/analyze", response_model=FoodAnalyzeResponse)
async def analyze_meal(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    image: Annotated[UploadFile | None, File()] = None,
    description: Annotated[str | None, Form()] = None,
) -> FoodAnalyzeResponse:
    settings = get_settings()
    clean_description = description.strip() if description and description.strip() else None

    if image is None and clean_description is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide either a meal image or a meal description.",
        )

    image_bytes: bytes | None = None
    mime_type: str | None = None
    image_storage_path: str | None = None
    signed_url: str | None = None

    client = get_user_client(user.access_token)

    if image is not None:
        mime_type = (image.content_type or "").lower()
        if mime_type not in ALLOWED_IMAGE_MIME_TYPES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unsupported image type. Upload JPEG, PNG, or WebP.",
            )

        image_bytes = await image.read()
        if len(image_bytes) == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded image is empty.",
            )
        if len(image_bytes) > settings.max_upload_bytes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Image exceeds maximum allowed size of {settings.max_upload_bytes} bytes.",
            )

        safe_name = _sanitize_filename(image.filename)
        image_storage_path = f"{user.id}/food/{uuid.uuid4()}-{safe_name}"

        try:
            client.storage.from_(settings.supabase_food_bucket).upload(
                path=image_storage_path,
                file=image_bytes,
                file_options={"content-type": mime_type, "upsert": "false"},
            )
        except Exception as exc:
            logger.exception("Failed to upload meal image to bucket=%s path=%s", settings.supabase_food_bucket, image_storage_path)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Failed to upload meal image to storage: {exc}",
            ) from exc

        signed_url = _create_signed_url(client, image_storage_path)

    try:
        analysis = analyze_meal_with_gemini(
            image_bytes=image_bytes,
            mime_type=mime_type,
            description=clean_description,
        )
    except Exception as exc:
        logger.exception("Meal analysis failed for image_storage_path=%s", image_storage_path)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "message": f"Meal analysis failed: {exc}",
                "image_storage_path": image_storage_path,
                "signed_url": signed_url,
            },
        ) from exc

    return FoodAnalyzeResponse(
        items=analysis.items,
        estimated_total_calories=analysis.estimated_total_calories,
        confidence_note=analysis.confidence_note,
        image_storage_path=image_storage_path,
        signed_url=signed_url,
    )


@router.post("/logs", response_model=FoodLogOut, status_code=status.HTTP_201_CREATED)
def create_food_log(
    body: FoodLogCreateRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> FoodLogOut:
    client = get_user_client(user.access_token)
    logged_dt = body.logged_at or datetime.now(timezone.utc)
    if logged_dt.tzinfo is None:
        logged_dt = logged_dt.replace(tzinfo=timezone.utc)

    payload = {
        "owner_user_id": user.id,
        "image_storage_path": body.image_storage_path,
        "food_description": body.food_description.strip(),
        "portion_description": body.portion_description.strip() if body.portion_description else None,
        "estimated_calories": body.estimated_calories,
        "corrected_calories": body.corrected_calories,
        "logged_at": logged_dt.isoformat(),
    }

    try:
        res = client.table("food_logs").insert(payload).execute()
        created_rows = cast(list[dict[str, Any]], res.data or [])
        created = created_rows[0] if created_rows else None
        if not created:
            raise RuntimeError("No row returned from food_logs insert.")
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to save food log.",
        ) from exc

    return _to_food_log_out(client, created, timezone(timedelta(hours=5, minutes=30)))


@router.get("/logs", response_model=FoodLogListResponse)
def list_food_logs(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    target_date: Annotated[date | None, Query(alias="date")] = None,
    tz_offset: Annotated[str, Query()] = "+05:30",
) -> FoodLogListResponse:
    tz = _parse_tz_offset(tz_offset)
    local_day = target_date or datetime.now(tz).date()

    start_local = datetime.combine(local_day, time.min, tzinfo=tz)
    end_local = datetime.combine(local_day, time.max, tzinfo=tz)
    start_utc = start_local.astimezone(timezone.utc).isoformat()
    end_utc = end_local.astimezone(timezone.utc).isoformat()

    client = get_user_client(user.access_token)
    res = (
        client.table("food_logs")
        .select("*")
        .eq("owner_user_id", user.id)
        .gte("logged_at", start_utc)
        .lte("logged_at", end_utc)
        .order("logged_at", desc=False)
        .execute()
    )

    rows = cast(list[dict[str, Any]], res.data or [])
    logs = [_to_food_log_out(client, row, tz) for row in rows]
    daily_total = round(sum(item.effective_calories for item in logs), 2)

    return FoodLogListResponse(
        date=local_day,
        tz_offset=tz_offset,
        daily_total_calories=daily_total,
        logs=logs,
    )


@router.get("/logs/{log_id}", response_model=FoodLogOut)
def get_food_log(
    log_id: str,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    tz_offset: Annotated[str, Query()] = "+05:30",
) -> FoodLogOut:
    tz = _parse_tz_offset(tz_offset)
    client = get_user_client(user.access_token)
    row = _get_owned_log(client, user.id, log_id)
    return _to_food_log_out(client, row, tz)


@router.patch("/logs/{log_id}", response_model=FoodLogOut)
def update_food_log(
    log_id: str,
    body: FoodLogUpdateRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    tz_offset: Annotated[str, Query()] = "+05:30",
) -> FoodLogOut:
    tz = _parse_tz_offset(tz_offset)
    client = get_user_client(user.access_token)
    existing = _get_owned_log(client, user.id, log_id)

    # Never overwrite estimated_calories on user edits.
    patch = body.model_dump(exclude_unset=True)
    if "food_description" in patch and patch["food_description"] is not None:
        patch["food_description"] = patch["food_description"].strip()
    if "portion_description" in patch and patch["portion_description"] is not None:
        patch["portion_description"] = patch["portion_description"].strip()
    if "logged_at" in patch and patch["logged_at"] is not None:
        dt = patch["logged_at"]
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        patch["logged_at"] = dt.isoformat()

    if not patch:
        updated = existing
    else:
        res = (
            client.table("food_logs")
            .update(patch)
            .eq("id", log_id)
            .eq("owner_user_id", user.id)
            .execute()
        )
        updated_rows = cast(list[dict[str, Any]], res.data or [])
        updated = updated_rows[0] if updated_rows else existing

    return _to_food_log_out(client, updated, tz)


@router.delete("/logs/{log_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_food_log(
    log_id: str,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> Response:
    settings = get_settings()
    client = get_user_client(user.access_token)
    existing = _get_owned_log(client, user.id, log_id)

    client.table("food_logs").delete().eq("id", log_id).eq("owner_user_id", user.id).execute()

    storage_path = existing.get("image_storage_path")
    if storage_path:
        try:
            client.storage.from_(settings.supabase_food_bucket).remove([str(storage_path)])
        except Exception:
            pass

    return Response(status_code=status.HTTP_204_NO_CONTENT)
