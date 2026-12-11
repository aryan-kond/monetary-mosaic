import { useEffect, useRef, useState } from 'react';
import * as settingsApi from '../api/settings';
import type { Budgets, HiddenList } from '../api/settings';
import {
  defaultCategoryLimits,
  defaultMonthlyBudget,
  type BudgetCategoryId,
} from '../data/budgets';
import { explainError } from '../utils/explainError';

type Status = 'loading' | 'ready' | 'error';

const DEFAULT_BUDGETS: Budgets = {
  monthlyBudget: defaultMonthlyBudget,
  categoryLimits: defaultCategoryLimits,
};

const NOTHING_HIDDEN: Record<HiddenList, string[]> = {
  recurring: [],
  unusual: [],
};

const sameBudgets = (a: Budgets, b: Budgets) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The monthly budget, the category limits, and the lists of things a person chose to hide. They are
 * saved to the account. A change shows straight away so the screen feels instant, and if it cannot be
 * saved it goes back to what was last saved, and the person is told.
 */
export function useAccountSettings() {
  const [status, setStatus] = useState<Status>('loading');
  const [attempt, setAttempt] = useState(0);
  const [budgets, setBudgets] = useState<Budgets>(DEFAULT_BUDGETS);
  const [hidden, setHidden] = useState<Record<HiddenList, string[]>>(NOTHING_HIDDEN);
  const [problem, setProblem] = useState<string | null>(null);

  /** What the screen shows now, kept in refs so quick successive budget changes never use stale values. */
  const latestBudgets = useRef<Budgets>(DEFAULT_BUDGETS);

  /** What the server last accepted. */
  const confirmedBudgets = useRef<Budgets>(DEFAULT_BUDGETS);

  /** Saves happen one after another, so the last change is always the one that wins. */
  const [enqueue] = useState(() => {
    let queue = Promise.resolve();

    return (job: () => Promise<void>) => {
      queue = queue.then(job);
    };
  });

  const showBudgets = (next: Budgets) => {
    latestBudgets.current = next;
    setBudgets(next);
  };

  useEffect(() => {
    let cancelled = false;

    settingsApi
      .fetchSettings()
      .then((settings) => {
        if (cancelled) return;

        const loaded = settings.budgets ?? DEFAULT_BUDGETS;

        confirmedBudgets.current = loaded;
        showBudgets(loaded);
        setHidden(settings.hidden);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const reload = () => {
    setStatus('loading');
    setAttempt((current) => current + 1);
  };

  const commitBudgets = (next: Budgets) => {
    showBudgets(next);

    enqueue(async () => {
      // Send whatever is on screen when this turn comes, so quick edits are saved together.
      const toSave = latestBudgets.current;

      if (sameBudgets(toSave, confirmedBudgets.current)) return;

      try {
        confirmedBudgets.current = await settingsApi.saveBudgets(toSave);
      } catch (error) {
        showBudgets(confirmedBudgets.current);
        setProblem(explainError(error, 'Your budget change could not be saved.'));
      }
    });
  };

  const setMonthlyBudget = (value: number) =>
    commitBudgets({
      ...latestBudgets.current,
      monthlyBudget: value,
    });

  /** Pass null to remove a category's limit. */
  const setCategoryLimit = (categoryId: BudgetCategoryId, limit: number | null) => {
    const limits = { ...latestBudgets.current.categoryLimits };

    if (limit === null) delete limits[categoryId];
    else limits[categoryId] = limit;

    commitBudgets({
      ...latestBudgets.current,
      categoryLimits: limits,
    });
  };

  const hide = (list: HiddenList) => (key: string) => {
    if (hidden[list].includes(key)) return;

    setHidden((current) => ({
      ...current,
      [list]: [...current[list], key],
    }));

    enqueue(async () => {
      try {
        await settingsApi.hideItem(list, key);
      } catch (error) {
        setHidden((current) => ({
          ...current,
          [list]: current[list].filter((item) => item !== key),
        }));

        setProblem(explainError(error, 'That could not be hidden.'));
      }
    });
  };

  const restoreAll = (list: HiddenList) => () => {
    const before = hidden[list];

    if (before.length === 0) return;

    setHidden((current) => ({
      ...current,
      [list]: [],
    }));

    enqueue(async () => {
      try {
        await settingsApi.restoreHidden(list);
      } catch (error) {
        setHidden((current) => ({
          ...current,
          [list]: before,
        }));

        setProblem(explainError(error, 'The hidden items could not be restored.'));
      }
    });
  };

  return {
    status,
    reload,
    problem,
    dismissProblem: () => setProblem(null),
    monthlyBudget: budgets.monthlyBudget,
    setMonthlyBudget,
    categoryLimits: budgets.categoryLimits,
    setCategoryLimit,
    recurringHidden: {
      hidden: hidden.recurring,
      hide: hide('recurring'),
      restoreAll: restoreAll('recurring'),
    },
    unusualHidden: {
      hidden: hidden.unusual,
      hide: hide('unusual'),
      restoreAll: restoreAll('unusual'),
    },
  };
}
