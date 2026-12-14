import { createContext, useContext, useState, type PropsWithChildren } from 'react';
import {
  defaultDetectedFoods,
  foodDays,
  initialLoggedMeals,
  itemCalories,
  type DetectedFood,
  type LoggedMeal,
} from './data';

type FoodLogState = {
  photoUri: string | null;
  useDemoPhoto: boolean;
  setPhotoUri: (uri: string | null, demo?: boolean) => void;
  detectedFoods: DetectedFood[];
  setPortion: (foodId: string, portionLabel: string) => void;
  resetEstimate: () => void;
  dayIndex: number;
  setDayIndex: (index: number) => void;
  meals: LoggedMeal[];
  saveCurrentMeal: () => void;
};

const FoodLogContext = createContext<FoodLogState | null>(null);

export function FoodLogProvider({ children }: PropsWithChildren) {
  const [photoUri, setPhoto] = useState<string | null>(null);
  const [useDemoPhoto, setUseDemoPhoto] = useState(true);
  const [detectedFoods, setDetectedFoods] = useState<DetectedFood[]>(defaultDetectedFoods);
  const [dayIndex, setDayIndex] = useState(1); // Today, 24 Jan
  const [meals, setMeals] = useState<LoggedMeal[]>(initialLoggedMeals);

  function setPhotoUri(uri: string | null, demo = false) {
    setPhoto(uri);
    setUseDemoPhoto(demo);
  }

  function setPortion(foodId: string, portionLabel: string) {
    setDetectedFoods((prev) =>
      prev.map((item) =>
        item.id === foodId ? { ...item, selectedPortion: portionLabel } : item,
      ),
    );
  }

  function resetEstimate() {
    setDetectedFoods(defaultDetectedFoods);
  }

  function saveCurrentMeal() {
    const activeDay = foodDays[dayIndex]?.key ?? '2025-01-24';
    const items = detectedFoods.map((item) => ({
      name: item.name,
      portion: item.selectedPortion,
      calories: itemCalories(item),
    }));
    const total = items.reduce((sum, item) => sum + item.calories, 0);
    const dayMeals = meals.filter((m) => m.dayKey === activeDay);
    const hasLunch = dayMeals.some((m) => m.type === 'Lunch');
    const type = hasLunch ? 'Dinner' : 'Lunch';
    const time = hasLunch ? '7:30 PM' : '1:00 PM';

    const newMeal: LoggedMeal = {
      id: `meal-${Date.now()}`,
      dayKey: activeDay,
      type,
      time,
      summary: 'Rice, Dal and Vegetables',
      calories: total,
      items,
    };

    setMeals((prev) => [...prev, newMeal]);
  }

  return (
    <FoodLogContext.Provider
      value={{
        photoUri,
        useDemoPhoto,
        setPhotoUri,
        detectedFoods,
        setPortion,
        resetEstimate,
        dayIndex,
        setDayIndex,
        meals,
        saveCurrentMeal,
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
