import { formatDisplayDate, shiftIsoDate as shiftIso, todayIsoLocal as todayIso } from '@/lib/date';

export type MealLabel = 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner';

export type AnalyzedFoodItem = {
  id: string;
  name: string;
  portion_description: string;
  base_portion: string;
  base_calories: number;
  multiplier: number;
  estimated_calories: number;
};

export type FoodAnalyzeDraft = {
  items: AnalyzedFoodItem[];
  estimated_total_calories: number;
  confidence_note: string;
  image_storage_path: string | null;
  signed_url: string | null;
};

// Aligned with public.food_logs + FastAPI FoodLogOut
export type FoodLogEntry = {
  id: string;
  owner_user_id: string;
  image_storage_path: string | null;
  signed_url: string | null;
  food_description: string;
  portion_description: string | null;
  estimated_calories: number;
  corrected_calories: number | null;
  effective_calories: number;
  meal_type: MealLabel;
  logged_at: string;
  created_at: string | null;
};

export const DEFAULT_DAILY_CALORIE_GOAL = 1800;

export const PORTION_MULTIPLIERS = [
  { label: '½×', multiplier: 0.5 },
  { label: '1× (Detected)', multiplier: 1 },
  { label: '1.5×', multiplier: 1.5 },
  { label: '2×', multiplier: 2 },
] as const;

export function todayIsoLocal(): string {
  return todayIso();
}

export function shiftIsoDate(dateIso: string, deltaDays: number): string {
  return shiftIso(dateIso, deltaDays);
}

export function formatDayLabel(dateIso: string): string {
  const today = todayIsoLocal();
  const yesterday = shiftIsoDate(today, -1);
  const tomorrow = shiftIsoDate(today, 1);
  const formatted = formatDisplayDate(dateIso, dateIso);

  if (dateIso === today) return `Today, ${formatted}`;
  if (dateIso === yesterday) return `Yesterday, ${formatted}`;
  if (dateIso === tomorrow) return `Tomorrow, ${formatted}`;
  return formatted;
}

export function formatTimeLabel(isoTimestamp: string): string {
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}
