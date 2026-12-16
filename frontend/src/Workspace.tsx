import { useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import type { User } from './api/auth';
import { AppShell } from './components/AppShell/AppShell';
import { Button } from './components/Button/Button';
import { FirstRunBanner } from './components/FirstRunBanner/FirstRunBanner';
import { PageHeader } from './components/PageHeader/PageHeader';
import { ProblemBanner } from './components/ProblemBanner/ProblemBanner';
import { SessionNotice } from './components/SessionNotice/SessionNotice';
import { primaryNav, utilityNav, type NavId } from './components/Sidebar/navItems';
import { UndoToast } from './components/UndoToast/UndoToast';
import { useAccountSettings } from './hooks/useAccountSettings';
import { describeChange, useTransactionEdits } from './hooks/useTransactionEdits';
import { BudgetsPage } from './pages/Budgets/BudgetsPage';
import { ImportPage } from './pages/Import/ImportPage';
import { InsightsPage } from './pages/Insights/InsightsPage';
import { OverviewPage } from './pages/Overview/OverviewPage';
import { RecurringPage } from './pages/Recurring/RecurringPage';
import { SettingsPage } from './pages/Settings/SettingsPage';
import { TransactionsPage } from './pages/Transactions/TransactionsPage';
import { getReportingPeriod } from './utils/reportingPeriod';
import { PageLoader } from './components/PageLoader/PageLoader';
import './App.css';

const allNavItems = [...primaryNav, ...utilityNav];

interface WorkspaceProps {
  user: User;
  /** True while sign-in is switched off for development. */
  authDisabled: boolean;
  onSignOut: () => Promise<void>;
}

export function Workspace({ user, authDisabled, onSignOut }: WorkspaceProps) {
  const [activeId, setActiveId] = useState<NavId>('overview');
  /** The import flow lives inside Transactions, so this only matters on that screen. */
  const [importing, setImporting] = useState(false);
  const [addingSample, setAddingSample] = useState(false);
  const {
    status: dataStatus,
    reload: reloadData,
    problem: dataProblem,
    dismissProblem: dismissDataProblem,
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
  } = useTransactionEdits();
  const settings = useAccountSettings();
  const {
    monthlyBudget,
    setMonthlyBudget,
    categoryLimits,
    setCategoryLimit,
    recurringHidden,
    unusualHidden,
  } = settings;

  // The transactions and the settings load separately. The app waits for both.
  const status =
    dataStatus === 'error' || settings.status === 'error'
      ? 'error'
      : dataStatus === 'loading' || settings.status === 'loading'
        ? 'loading'
        : 'ready';
  const problem = dataProblem ?? settings.problem;
  const dismissProblem = () => {
    dismissDataProblem();
    settings.dismissProblem();
  };
  const reload = () => {
    reloadData();
    settings.reload();
  };

  // The Overview covers the month of the latest transaction, so edits and imports can move it.
  const period = getReportingPeriod(transactions);
  const hasSampleData = transactions.some((transaction) => transaction.isSample);

  const activeItem = allNavItems.find((item) => item.id === activeId) ?? primaryNav[0];
  const isOverview = activeId === 'overview';
  const isTransactions = activeId === 'transactions';
  const showImport = isTransactions && importing;
  const showsData =
    isOverview ||
    isTransactions ||
    activeId === 'budgets' ||
    activeId === 'recurring' ||
    activeId === 'insights';
  const showsSampleData = showsData && !showImport && hasSampleData;
  const showFirstRun =
    showsData && !showImport && transactions.length === 0 && history.length === 0;

  // Any move to another screen starts at the top of the page.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeId, importing]);

  if (status === 'loading') return <PageLoader />;
  if (status === 'error') {
    return (
      <SessionNotice
        title="We couldn't load your data"
        text="Nothing has been lost. Check your connection and try again."
        action={{ label: 'Try again', onClick: reload }}
      />
    );
  }

  const navigate = (id: NavId) => {
    setActiveId(id);
    setImporting(false);
  };

  const startImport = () => {
    setActiveId('transactions');
    setImporting(true);
  };

  const handleAddSample = async () => {
    setAddingSample(true);
    await addSampleData();
    setAddingSample(false);
  };

  const renderPage = () => {
    if (showImport) {
      return (
        <ImportPage
          transactions={transactions}
          rules={rules}
          onImport={importTransactions}
          onViewTransactions={() => setImporting(false)}
        />
      );
    }

    switch (activeId) {
      case 'overview':
        return (
          <OverviewPage
            transactions={transactions}
            period={period}
            monthlyBudget={monthlyBudget}
            onViewAllTransactions={() => navigate('transactions')}
          />
        );
      case 'transactions':
        return (
          <TransactionsPage
            transactions={transactions}
            period={period}
            rules={rules}
            onSaveTransaction={saveTransaction}
            onDeleteTransaction={deleteTransaction}
            onImportStatement={startImport}
          />
        );
      case 'budgets':
        return (
          <BudgetsPage
            transactions={transactions}
            period={period}
            monthlyBudget={monthlyBudget}
            categoryLimits={categoryLimits}
            onMonthlyBudgetChange={setMonthlyBudget}
            onCategoryLimitChange={setCategoryLimit}
          />
        );
      case 'recurring':
        return (
          <RecurringPage
            transactions={transactions}
            period={period}
            hiddenKeys={recurringHidden.hidden}
            onHide={recurringHidden.hide}
            onRestoreAll={recurringHidden.restoreAll}
          />
        );
      case 'insights':
        return (
          <InsightsPage
            transactions={transactions}
            period={period}
            hiddenKeys={unusualHidden.hidden}
            onHide={unusualHidden.hide}
            onRestoreAll={unusualHidden.restoreAll}
          />
        );
      case 'settings':
        return (
          <SettingsPage
            transactions={transactions}
            history={history}
            rules={savedRules}
            account={{ name: user.name, email: user.email, authDisabled, onSignOut }}
            onUndoImport={undoImport}
            onRemoveSample={removeSampleData}
            onRemoveRule={removeRule}
          />
        );
      default:
        return <p className="page-placeholder">This screen will be built in a later step.</p>;
    }
  };

  const renderAction = () => {
    if (showImport) {
      return (
        <Button variant="secondary" onClick={() => setImporting(false)}>
          Back to transactions
        </Button>
      );
    }
    if (isOverview || isTransactions) {
      return (
        <Button icon={<Upload size={18} strokeWidth={1.75} />} onClick={startImport}>
          Import statement
        </Button>
      );
    }
    return undefined;
  };

  return (
    <>
      <AppShell
        activeId={activeId}
        onNavigate={navigate}
        dataNote={
          hasSampleData
            ? { title: 'Sample data', text: 'Figures shown are examples, not from a bank account.' }
            : {
                title: 'Your imported data',
                text: 'From the files you uploaded. Nothing is connected to a bank.',
              }
        }
        account={{
          name: user.name,
          email: user.email,
          authDisabled,
          onOpenAccount: () => navigate('settings'),
          onSignOut,
        }}
      >
        <PageHeader
          title={showImport ? 'Import statement' : activeItem.label}
          period={showsData && !showImport && period ? period.label : undefined}
          sampleData={showsSampleData}
          action={renderAction()}
        />
        {problem && <ProblemBanner message={problem} onDismiss={dismissProblem} />}
        {showFirstRun && (
          <FirstRunBanner
            name={user.name}
            busy={addingSample}
            onAddSample={() => void handleAddSample()}
          />
        )}
        {renderPage()}
      </AppShell>
      <UndoToast
        message={lastChange ? describeChange(lastChange) : null}
        messageId={lastChange?.id ?? null}
        onUndo={undo}
        onDismiss={dismiss}
      />
    </>
  );
}
