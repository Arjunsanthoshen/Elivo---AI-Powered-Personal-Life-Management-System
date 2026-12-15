import { createContext, useContext, useState, type PropsWithChildren } from 'react';
import { initialGoals, type SavingsGoal } from './data';

type NewGoal = Omit<SavingsGoal, 'id' | 'activity'>;
type GoalsStore = {
  goals: SavingsGoal[];
  createGoal: (goal: NewGoal) => SavingsGoal;
  addSavings: (goalId: string, amount: number) => boolean;
  getGoal: (goalId: string) => SavingsGoal | undefined;
};

const GoalsContext = createContext<GoalsStore | null>(null);

export function GoalsProvider({ children }: PropsWithChildren) {
  const [goals, setGoals] = useState(initialGoals);

  function createGoal(details: NewGoal) {
    const id = `goal-${Date.now()}`;
    const goal: SavingsGoal = {
      ...details,
      id,
      activity: details.saved > 0
        ? [{ id: `${id}-initial`, amount: details.saved, date: new Date().toISOString().slice(0, 10) }]
        : [],
    };
    setGoals((current) => [...current, goal]);
    return goal;
  }

  function addSavings(goalId: string, amount: number) {
    const goal = goals.find((item) => item.id === goalId);
    if (!goal || amount <= 0 || goal.saved + amount > goal.target) return false;
    setGoals((current) => current.map((goal) => {
      if (goal.id !== goalId) return goal;
      return {
        ...goal,
        saved: goal.saved + amount,
        activity: [...goal.activity, {
          id: `${goalId}-${Date.now()}`,
          amount,
          date: new Date().toISOString().slice(0, 10),
        }],
      };
    }));
    return true;
  }

  return (
    <GoalsContext.Provider value={{ goals, createGoal, addSavings, getGoal: (id) => goals.find((goal) => goal.id === id) }}>
      {children}
    </GoalsContext.Provider>
  );
}

export function useGoals() {
  const context = useContext(GoalsContext);
  if (!context) throw new Error('useGoals requires GoalsProvider');
  return context;
}
