import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import * as dataApi from '../api/data';
import type { ImportRecord } from '../api/data';
import { categories, type CategoryId } from '../data/categories';
import { transactions as sampleTransactions, type Transaction } from '../data/transactions';
import { formatCurrency } from '../utils/formatCurrency';
import { formatShortDate } from '../utils/formatDate';
import { ruleKey } from '../utils/merchantRules';

export { ruleKey };
export type { ImportRecord };

/** The details a person can edit. */
export interface TransactionDetails {
  merchant: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  /** In rupees, always positive. */
  amount: number;
  categoryId: CategoryId;
}

/** A category the person asked us to remember for a merchant. */
export interface SavedRule {
  merchant: string;
  categoryId: CategoryId;
}

/** What was changed last, kept so the change can be undone. */
export type TransactionEdit =
  | {
      kind: 'edit';
      /** Increases with every change, so the toast can tell two similar ones apart. */
      id: number;
      before: Transaction;
      after: TransactionDetails;
      /** Present when the person chose to remember this category for the merchant. */
      rule?: { key: string; previous?: SavedRule };
    }
  | {
      kind: 'delete';
      id: number;
      transaction: Transaction;
      /** Where it was in the list, so Undo puts it back in the same place. */
      index: number;
    };

export type NewTransaction = Omit<Transaction, 'id' | 'importId' | 'isSample'>;

export interface ImportInput {
  fileName: string;
  isSample: boolean;
  rows: NewTransaction[];
  skippedDuplicates: number;
  excluded: number;
}

export type DataStatus = 'loading' | 'ready' | 'error';

const listFormat = new Intl.ListFormat('en-IN', { style: 'long', type: 'conjunction' });

/** Plain-language confirmation that says what changed. */
export function describeChange(change: TransactionEdit): string {
  if (change.kind === 'delete') {
    const { transaction } = change;
    return `Deleted ${transaction.merchant}, ${formatCurrency(transaction.amount)} on ${formatShortDate(transaction.date)}.`;
  }

  const { before, after, rule } = change;
  const changed: string[] = [];
  if (before.merchant !== after.merchant) changed.push('merchant');
  if (before.date !== after.date) changed.push('date');
  if (before.amount !== after.amount) changed.push('amount');
  if (before.categoryId !== after.categoryId) changed.push('category');

  const newLabel = categories[after.categoryId].label;
  let base: string;

  if (changed.length === 0) {
    base = before.needsReview
      ? `Confirmed ${newLabel} for ${after.merchant}.`
      : `Kept ${newLabel} for ${after.merchant}.`;
  } else if (changed.length > 1) {
    base = `Updated ${after.merchant}: ${listFormat.format(changed)}.`;
  } else {
    switch (changed[0]) {
      case 'merchant':
        base = `Renamed ${before.merchant} to ${after.merchant}.`;
        break;
      case 'date':
        base = `${after.merchant} date changed from ${formatShortDate(before.date)} to ${formatShortDate(after.date)}.`;
        break;
      case 'amount':
        base = `${after.merchant} amount changed from ${formatCurrency(before.amount)} to ${formatCurrency(after.amount)}.`;
        break;
      default:
        base = `${after.merchant} moved from ${categories[before.categoryId].label} to ${newLabel}.`;
    }
  }

  return rule ? `${base} Future ${after.merchant} transactions will use ${newLabel}.` : base;
}

/** Turns whatever went wrong into one plain sentence for the person. */
function explain(error: unknown, what: string): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Your session has ended. Reload the page to sign in again.';
    if (error.code === 'network') {
      return `${what} We couldn't reach the server. Check your connection and try again.`;
    }
    if (error.status === 404) {
      return `${what} It may have been changed in another window. Reload the page to see the latest.`;
    }
    return `${what} ${error.message}`;
  }
  return `${what} Please try again.`;
}

/**
 * Holds the person's transactions, remembered merchant rules, and import history. Everything is
 * saved to their account: a change is shown here only once the server has accepted it, so what is
 * on screen is always what is saved. The last edit or deletion can be undone.
 */
export function useTransactionEdits() {
  const [status, setStatus] = useState<DataStatus>('loading');
  const [attempt, setAttempt] = useState(0);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [ruleList, setRuleList] = useState<Record<string, SavedRule>>({});
  const [history, setHistory] = useState<ImportRecord[]>([]);
  const [lastChange, setLastChange] = useState<TransactionEdit | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const changeCount = useRef(0);
  const undoing = useRef(false);

  // Load everything when the app opens, and again whenever the person asks to retry.
  useEffect(() => {
    let cancelled = false;
    dataApi
      .fetchAll()
      .then((data) => {
        if (cancelled) return;
        setTransactions(data.transactions);
        setHistory(data.imports);
        setRuleList(
          Object.fromEntries(
            data.rules.map((rule) => [
              rule.key,
              { merchant: rule.merchant, categoryId: rule.categoryId },
            ]),
          ),
        );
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

  /** Runs a change. If it fails, the person is told, and nothing on screen changes. */
  const change = async (what: string, action: () => Promise<void>) => {
    try {
      await action();
    } catch (error) {
      setProblem(explain(error, what));
    }
  };

  /** The simple merchant-to-category map that the edit and import screens use. */
  const rules = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(ruleList).map(([key, rule]) => [key, rule.categoryId]),
      ) as Record<string, CategoryId>,
    [ruleList],
  );

  /** The same rules as a list, with their merchant names, for the Settings screen. */
  const savedRules = useMemo(
    () => Object.entries(ruleList).map(([key, rule]) => ({ key, ...rule })),
    [ruleList],
  );

  const saveTransaction = (
    transactionId: string,
    details: TransactionDetails,
    rememberRule: boolean,
  ) => {
    const target = transactions.find((transaction) => transaction.id === transactionId);
    if (!target) return;
    const key = ruleKey(details.merchant);
    const previousRule = ruleList[key];

    void change('Your change could not be saved.', async () => {
      const updated = await dataApi.updateTransaction(transactionId, {
        ...details,
        needsReview: false,
      });
      setTransactions((list) =>
        list.map((transaction) => (transaction.id === transactionId ? updated : transaction)),
      );

      let rule: { key: string; previous?: SavedRule } | undefined;
      if (rememberRule) {
        try {
          await dataApi.saveRule(details.merchant, details.categoryId);
          setRuleList((current) => ({
            ...current,
            [key]: { merchant: details.merchant, categoryId: details.categoryId },
          }));
          rule = { key, previous: previousRule };
        } catch (error) {
          setProblem(explain(error, 'The change was saved, but the rule could not be saved.'));
        }
      }

      changeCount.current += 1;
      setLastChange({
        kind: 'edit',
        id: changeCount.current,
        before: target,
        after: details,
        rule,
      });
    });
  };

  const deleteTransaction = (transactionId: string) => {
    const index = transactions.findIndex((transaction) => transaction.id === transactionId);
    if (index === -1) return;
    const transaction = transactions[index];

    void change('The transaction could not be deleted.', async () => {
      await dataApi.deleteTransaction(transactionId);
      setTransactions((list) => list.filter((item) => item.id !== transactionId));
      changeCount.current += 1;
      setLastChange({ kind: 'delete', id: changeCount.current, transaction, index });
    });
  };

  const undo = () => {
    if (!lastChange || undoing.current) return;
    const current = lastChange;
    undoing.current = true;

    void change('That could not be undone.', async () => {
      if (current.kind === 'delete') {
        const restored = await dataApi.restoreTransaction(current.transaction.id);
        setTransactions((list) => {
          const next = [...list];
          next.splice(Math.min(current.index, next.length), 0, restored);
          return next;
        });
      } else {
        const { before, rule } = current;
        const reverted = await dataApi.updateTransaction(before.id, {
          merchant: before.merchant,
          date: before.date,
          categoryId: before.categoryId,
          amount: before.amount,
          needsReview: Boolean(before.needsReview),
        });
        setTransactions((list) =>
          list.map((transaction) => (transaction.id === before.id ? reverted : transaction)),
        );

        if (rule) {
          if (rule.previous) {
            await dataApi.saveRule(rule.previous.merchant, rule.previous.categoryId);
            setRuleList((rules) => ({ ...rules, [rule.key]: rule.previous as SavedRule }));
          } else {
            await dataApi.deleteRule(rule.key);
            setRuleList((rules) => {
              const next = { ...rules };
              delete next[rule.key];
              return next;
            });
          }
        }
      }
      setLastChange(null);
    }).finally(() => {
      undoing.current = false;
    });
  };

  const dismiss = () => setLastChange(null);

  /**
   * Saves the imported transactions and records the import in the history. Unlike the others, this
   * throws when it fails, so the import screen can stay where it is and say so.
   */
  const importTransactions = async (input: ImportInput): Promise<void> => {
    const result = await dataApi.createImport({
      fileName: input.fileName,
      isSample: input.isSample,
      skippedDuplicates: input.skippedDuplicates,
      excluded: input.excluded,
      rows: input.rows.map((row) => ({
        merchant: row.merchant,
        date: row.date,
        categoryId: row.categoryId,
        amount: row.amount,
        direction: row.direction,
        needsReview: Boolean(row.needsReview),
      })),
    });
    setTransactions((list) => [...list, ...result.transactions]);
    setHistory((list) => [...list, result.import]);
  };

  /** Removes everything an import added, and marks it as undone in the history. */
  const undoImport = (importId: string) => {
    void change('The import could not be undone.', async () => {
      const record = await dataApi.undoImport(importId);
      setTransactions((list) => list.filter((transaction) => transaction.importId !== importId));
      setHistory((list) => list.map((item) => (item.id === importId ? record : item)));
      setLastChange(null);
    });
  };

  /** Adds the example transactions, flagged as samples. */
  const addSampleData = (): Promise<void> =>
    change('The sample data could not be added.', async () => {
      const added = await dataApi.addSampleData(
        sampleTransactions.map((row) => ({
          merchant: row.merchant,
          date: row.date,
          categoryId: row.categoryId,
          amount: row.amount,
          direction: row.direction,
          needsReview: Boolean(row.needsReview),
        })),
      );
      setTransactions((list) => [...list, ...added]);
    });

  /** Removes the example transactions, and the history of importing the sample statement. */
  const removeSampleData = () => {
    void change('The sample data could not be removed.', async () => {
      await dataApi.removeSampleData();
      setTransactions((list) => list.filter((transaction) => !transaction.isSample));
      setHistory((list) => list.filter((record) => !record.isSample));
      setLastChange(null);
    });
  };

  const removeRule = (key: string) => {
    void change('The rule could not be removed.', async () => {
      await dataApi.deleteRule(key);
      setRuleList((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    });
  };

  return {
    status,
    reload,
    problem,
    dismissProblem: () => setProblem(null),
    transactions,
    rules,
    savedRules,
    history,
    lastChange,
    saveTransaction,
    deleteTransaction,
    undo,
    dismiss,
    importTransactions,
    undoImport,
    addSampleData,
    removeSampleData,
    removeRule,
  };
}
