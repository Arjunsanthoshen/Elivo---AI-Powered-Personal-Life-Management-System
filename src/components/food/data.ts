import type { AndroidSymbol, SFSymbol } from 'expo-symbols';

export type PortionOption = {
  label: string;
  multiplier: number;
};

export type DetectedFood = {
  id: string;
  name: string;
  baseCalories: number;
  selectedPortion: string;
  portions: PortionOption[];
  swatchColor: string;
  icon: { ios: SFSymbol; android: AndroidSymbol };
};

export type MealType = 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack';

export type LoggedMeal = {
  id: string;
  dayKey: string;
  type: MealType;
  time: string;
  summary: string;
  calories: number;
  items: { name: string; portion: string; calories: number }[];
};

export const DAILY_CALORIE_GOAL = 1800;

export const defaultDetectedFoods: DetectedFood[] = [
  {
    id: 'rice',
    name: 'Rice (cooked)',
    baseCalories: 190,
    selectedPortion: '200 g',
    portions: [
      { label: '100 g', multiplier: 0.5 },
      { label: '150 g', multiplier: 0.75 },
      { label: '200 g', multiplier: 1 },
      { label: '250 g', multiplier: 1.25 },
      { label: '300 g', multiplier: 1.5 },
    ],
    swatchColor: '#F1F5F9',
    icon: { ios: 'takeoutbag.and.cup.and.straw.fill', android: 'rice_bowl' },
  },
  {
    id: 'dal',
    name: 'Dal (lentil)',
    baseCalories: 170,
    selectedPortion: '1 cup (200 g)',
    portions: [
      { label: '½ cup (100 g)', multiplier: 0.5 },
      { label: '1 cup (200 g)', multiplier: 1 },
      { label: '1.5 cups (300 g)', multiplier: 1.5 },
      { label: '2 cups (400 g)', multiplier: 2 },
    ],
    swatchColor: '#FEF3C7',
    icon: { ios: 'flame.fill', android: 'soup_kitchen' },
  },
  {
    id: 'mixed-veg',
    name: 'Mixed Vegetables',
    baseCalories: 160,
    selectedPortion: '1 cup (180 g)',
    portions: [
      { label: '½ cup (90 g)', multiplier: 0.5 },
      { label: '1 cup (180 g)', multiplier: 1 },
      { label: '1.5 cups (270 g)', multiplier: 1.5 },
      { label: '2 cups (360 g)', multiplier: 2 },
    ],
    swatchColor: '#DCFCE7',
    icon: { ios: 'leaf.fill', android: 'eco' },
  },
];

export const foodDays = [
  { key: '2025-01-23', label: 'Yesterday, 23 Jan' },
  { key: '2025-01-24', label: 'Today, 24 Jan' },
  { key: '2025-01-25', label: 'Tomorrow, 25 Jan' },
] as const;

export const initialLoggedMeals: LoggedMeal[] = [
  {
    id: 'meal-23-1',
    dayKey: '2025-01-23',
    type: 'Breakfast',
    time: '8:30 AM',
    summary: 'Idli with Sambar',
    calories: 340,
    items: [
      { name: 'Idli (3 pcs)', portion: '180 g', calories: 210 },
      { name: 'Sambar', portion: '1 cup (200 g)', calories: 130 },
    ],
  },
  {
    id: 'meal-23-2',
    dayKey: '2025-01-23',
    type: 'Lunch',
    time: '1:15 PM',
    summary: 'Roti with Paneer Bhurji',
    calories: 610,
    items: [
      { name: 'Whole Wheat Roti', portion: '2 pcs', calories: 240 },
      { name: 'Paneer Bhurji', portion: '1 cup (180 g)', calories: 370 },
    ],
  },
  {
    id: 'meal-24-1',
    dayKey: '2025-01-24',
    type: 'Breakfast',
    time: '8:00 AM',
    summary: 'Oats with Banana',
    calories: 320,
    items: [
      { name: 'Rolled Oats (cooked)', portion: '1 cup (200 g)', calories: 210 },
      { name: 'Sliced Banana', portion: '1 medium', calories: 110 },
    ],
  },
  {
    id: 'meal-24-2',
    dayKey: '2025-01-24',
    type: 'Lunch',
    time: '1:00 PM',
    summary: 'Rice, Dal and Vegetables',
    calories: 520,
    items: [
      { name: 'Rice (cooked)', portion: '200 g', calories: 190 },
      { name: 'Dal (lentil)', portion: '1 cup (200 g)', calories: 170 },
      { name: 'Mixed Vegetables', portion: '1 cup (180 g)', calories: 160 },
    ],
  },
];

export function itemCalories(item: DetectedFood): number {
  const option = item.portions.find((p) => p.label === item.selectedPortion);
  return Math.round(item.baseCalories * (option?.multiplier ?? 1));
}
