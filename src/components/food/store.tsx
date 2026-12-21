import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform } from 'react-native';

import { useSession } from '@/auth/session';
import {
  DEFAULT_DAILY_CALORIE_GOAL,
  todayIsoLocal,
  type AnalyzedFoodItem,
  type FoodAnalyzeDraft,
  type FoodLogEntry,
} from '@/components/food/data';

const GOAL_STORAGE_KEY = 'elivo.food.dailyGoal.v1';

function resolveApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');

  if (Platform.OS !== 'web') {
    const hostUri = Constants.expoConfig?.hostUri;
    const host = hostUri?.split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return `http://${host}:8000`;
    }
    if (Platform.OS === 'android') {
      return 'http://10.0.2.2:8000';
    }
  }
  return 'http://localhost:8000';
}

const API_BASE_URL = resolveApiBaseUrl();

export type SelectedMealImage = {
  uri: string;
  name: string;
  mimeType: string;
  file?: File;
};

type FoodLogState = {
  selectedImage: SelectedMealImage | null;
  setSelectedImage: (img: SelectedMealImage | null) => void;
  mealDescription: string;
  setMealDescription: (text: string) => void;
  analyzing: boolean;
  analyzeError: string | null;
  draftEstimate: FoodAnalyzeDraft | null;
  correctedCalories: number;
  editingLogId: string | null;
  renameFoodItem: (itemId: string, newName: string) => void;
  setItemMultiplier: (itemId: string, multiplier: number, suffixLabel: string) => void;
  setManualCorrectedCalories: (value: number | null) => void;
  analyzeMeal: () => Promise<boolean>;
  startNewCapture: () => void;
  startEditingLog: (entry: FoodLogEntry) => void;
  saveMeal: () => Promise<boolean>;
  saving: boolean;
  saveError: string | null;
  selectedDate: string;
  setSelectedDate: (dateIso: string) => void;
  logs: FoodLogEntry[];
  dailyTotalCalories: number;
  loadingLogs: boolean;
  logsError: string | null;
  refreshLogs: () => Promise<void>;
  deleteLog: (logId: string) => Promise<void>;
  dailyCalorieGoal: number;
  setDailyCalorieGoal: (goal: number) => Promise<void>;
};

const FoodLogContext = createContext<FoodLogState | null>(null);

export function FoodLogProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const accessToken = session?.access_token;

  const [selectedImage, setSelectedImage] = useState<SelectedMealImage | null>(null);
  const [mealDescription, setMealDescription] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  const [draftEstimate, setDraftEstimate] = useState<FoodAnalyzeDraft | null>(null);
  const [manualCorrected, setManualCorrected] = useState<number | null>(null);
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [selectedDate, setSelectedDate] = useState<string>(todayIsoLocal);
  const [logs, setLogs] = useState<FoodLogEntry[]>([]);
  const [dailyTotalCalories, setDailyTotalCalories] = useState<number>(0);
  const [loadingLogs, setLoadingLogs] = useState<boolean>(Boolean(accessToken));
  const [logsError, setLogsError] = useState<string | null>(null);
  const [dailyCalorieGoal, setGoalState] = useState<number>(DEFAULT_DAILY_CALORIE_GOAL);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(GOAL_STORAGE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed >= 500 && parsed <= 10000) {
          setGoalState(Math.round(parsed));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function setDailyCalorieGoal(goal: number) {
    const clean = Math.max(500, Math.min(10000, Math.round(goal)));
    setGoalState(clean);
    await AsyncStorage.setItem(GOAL_STORAGE_KEY, String(clean)).catch(() => {});
  }

  const fetchLogsForDate = useCallback(
    async (dateIso: string) => {
      if (!accessToken) {
        setLogs([]);
        setDailyTotalCalories(0);
        setLoadingLogs(false);
        return;
      }

      try {
        const res = await fetch(
          `${API_BASE_URL}/api/food/logs?date=${encodeURIComponent(dateIso)}&tz_offset=%2B05%3A30`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        );
        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          throw new Error(errBody?.detail ?? `Failed to load food logs (${res.status}).`);
        }
        const data = (await res.json()) as {
          daily_total_calories: number;
          logs: FoodLogEntry[];
        };
        setLogs(data.logs ?? []);
        setDailyTotalCalories(Number(data.daily_total_calories ?? 0));
        setLogsError(null);
      } catch (err) {
        setLogs([]);
        setDailyTotalCalories(0);
        setLogsError(err instanceof Error ? err.message : 'Unable to load food logs.');
      } finally {
        setLoadingLogs(false);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setLoadingLogs(Boolean(accessToken));
      setLogsError(null);
      void fetchLogsForDate(selectedDate);
    });
    return () => {
      active = false;
    };
  }, [accessToken, selectedDate, fetchLogsForDate]);

  const refreshLogs = useCallback(async () => {
    setLoadingLogs(true);
    setLogsError(null);
    await fetchLogsForDate(selectedDate);
  }, [selectedDate, fetchLogsForDate]);

  async function analyzeMeal(): Promise<boolean> {
    if (!accessToken) {
      setAnalyzeError('You must be signed in to analyze a meal.');
      return false;
    }

    setAnalyzing(true);
    setAnalyzeError(null);
    setEditingLogId(null);
    setManualCorrected(null);

    try {
      const formData = new FormData();
      if (mealDescription.trim()) {
        formData.append('description', mealDescription.trim());
      }
      if (selectedImage) {
        if (Platform.OS === 'web' && selectedImage.file) {
          formData.append('image', selectedImage.file);
        } else {
          // React Native's native XMLHttpRequest handles { uri, name, type } FormData parts directly.
          formData.append('image', {
            uri: selectedImage.uri,
            name: selectedImage.name,
            type: selectedImage.mimeType,
          } as unknown as Blob);
        }
      }

      const payload = await new Promise<{
        items: { name: string; portion_description: string; estimated_calories: number }[];
        estimated_total_calories: number;
        confidence_note: string;
        image_storage_path: string | null;
        signed_url: string | null;
      }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${API_BASE_URL}/api/food/analyze`);
        xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
        xhr.onload = () => {
          try {
            const json = xhr.responseText ? JSON.parse(xhr.responseText) : null;
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(json);
            } else {
              const detail = json?.detail;
              const message =
                typeof detail === 'string'
                  ? detail
                  : detail?.message ?? `Meal analysis failed (${xhr.status}).`;
              reject(new Error(message));
            }
          } catch {
            reject(new Error(`Meal analysis failed (${xhr.status}).`));
          }
        };
        xhr.onerror = () => reject(new Error('Network error while uploading meal photo.'));
        xhr.send(formData);
      });

      const items: AnalyzedFoodItem[] = (payload.items ?? []).map((item, idx) => ({
        id: `item-${idx}-${Date.now()}`,
        name: item.name,
        portion_description: item.portion_description,
        base_portion: item.portion_description,
        base_calories: item.estimated_calories,
        multiplier: 1,
        estimated_calories: item.estimated_calories,
      }));

      setDraftEstimate({
        items,
        estimated_total_calories: payload.estimated_total_calories,
        confidence_note: payload.confidence_note,
        image_storage_path: payload.image_storage_path,
        signed_url: payload.signed_url,
      });
      return true;
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Unable to analyze meal.');
      return false;
    } finally {
      setAnalyzing(false);
    }
  }

  function renameFoodItem(itemId: string, newName: string) {
    const clean = newName.trim();
    if (!clean || !draftEstimate) return;
    setDraftEstimate({
      ...draftEstimate,
      items: draftEstimate.items.map((item) =>
        item.id === itemId ? { ...item, name: clean } : item,
      ),
    });
  }

  function setItemMultiplier(itemId: string, multiplier: number, suffixLabel: string) {
    if (!draftEstimate) return;
    setManualCorrected(null);
    setDraftEstimate({
      ...draftEstimate,
      items: draftEstimate.items.map((item) => {
        if (item.id !== itemId) return item;
        const nextPortion =
          multiplier === 1 ? item.base_portion : `${item.base_portion} (${suffixLabel})`;
        return {
          ...item,
          multiplier,
          portion_description: nextPortion,
          estimated_calories: Math.round(item.base_calories * multiplier),
        };
      }),
    });
  }

  const computedSum = draftEstimate
    ? draftEstimate.items.reduce((sum, item) => sum + item.estimated_calories, 0)
    : 0;
  const correctedCalories = manualCorrected ?? computedSum;

  function startNewCapture() {
    setSelectedImage(null);
    setMealDescription('');
    setAnalyzeError(null);
    setSaveError(null);
    setDraftEstimate(null);
    setManualCorrected(null);
    setEditingLogId(null);
  }

  function startEditingLog(entry: FoodLogEntry) {
    setEditingLogId(entry.id);
    setSaveError(null);
    setManualCorrected(entry.corrected_calories);
    setDraftEstimate({
      items: [
        {
          id: `edit-${entry.id}`,
          name: entry.food_description,
          portion_description: entry.portion_description ?? '1 serving',
          base_portion: entry.portion_description ?? '1 serving',
          base_calories: entry.effective_calories,
          multiplier: 1,
          estimated_calories: entry.effective_calories,
        },
      ],
      estimated_total_calories: entry.estimated_calories,
      confidence_note: 'Editing saved meal entry.',
      image_storage_path: entry.image_storage_path,
      signed_url: entry.signed_url,
    });
  }

  async function saveMeal(): Promise<boolean> {
    if (!accessToken || !draftEstimate) {
      setSaveError('No meal estimate available to save.');
      return false;
    }

    setSaving(true);
    setSaveError(null);

    const foodDescription =
      draftEstimate.items.length > 0
        ? draftEstimate.items.map((item) => item.name).join(', ')
        : mealDescription.trim() || 'Meal';
    const portionDescription =
      draftEstimate.items.length > 0
        ? draftEstimate.items
            .map((item) => `${item.name} (${item.portion_description})`)
            .join(', ')
        : null;

    const finalCorrected =
      correctedCalories !== draftEstimate.estimated_total_calories ? correctedCalories : null;

    try {
      if (editingLogId) {
        const res = await fetch(`${API_BASE_URL}/api/food/logs/${editingLogId}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            food_description: foodDescription,
            portion_description: portionDescription,
            corrected_calories: finalCorrected ?? correctedCalories,
          }),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          throw new Error(errBody?.detail ?? `Failed to update meal (${res.status}).`);
        }
      } else {
        const res = await fetch(`${API_BASE_URL}/api/food/logs`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            food_description: foodDescription,
            portion_description: portionDescription,
            estimated_calories: draftEstimate.estimated_total_calories,
            corrected_calories: finalCorrected,
            image_storage_path: draftEstimate.image_storage_path,
          }),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          throw new Error(errBody?.detail ?? `Failed to save meal (${res.status}).`);
        }
      }

      setEditingLogId(null);
      const today = todayIsoLocal();
      setSelectedDate(today);
      await fetchLogsForDate(today);
      return true;
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save meal.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function deleteLog(logId: string) {
    if (!accessToken) throw new Error('You must be signed in to delete a meal.');
    const res = await fetch(`${API_BASE_URL}/api/food/logs/${logId}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!res.ok && res.status !== 204) {
      const errBody = await res.json().catch(() => null);
      throw new Error(errBody?.detail ?? `Failed to delete meal (${res.status}).`);
    }
    await fetchLogsForDate(selectedDate);
  }

  return (
    <FoodLogContext.Provider
      value={{
        selectedImage,
        setSelectedImage,
        mealDescription,
        setMealDescription,
        analyzing,
        analyzeError,
        draftEstimate,
        correctedCalories,
        editingLogId,
        renameFoodItem,
        setItemMultiplier,
        setManualCorrectedCalories: setManualCorrected,
        analyzeMeal,
        startNewCapture,
        startEditingLog,
        saveMeal,
        saving,
        saveError,
        selectedDate,
        setSelectedDate,
        logs,
        dailyTotalCalories,
        loadingLogs,
        logsError,
        refreshLogs,
        deleteLog,
        dailyCalorieGoal,
        setDailyCalorieGoal,
      }}>
      {children}
    </FoodLogContext.Provider>
  );
}

export function useFoodLog() {
  const ctx = useContext(FoodLogContext);
  if (!ctx) throw new Error('useFoodLog requires a FoodLogProvider');
  return ctx;
}
