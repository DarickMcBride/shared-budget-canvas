import React, { useState } from 'react';
import { SetupScreen } from './components/auth/SetupScreen';
import { EditBottomSheet, type EditorTarget } from './components/editors/EditBottomSheet';
import { AppShell } from './components/layout/AppShell';
import { WhatIfBar } from './components/sandbox/WhatIfBar';
import { SearchFilterModal } from './components/search/SearchFilterModal';
import { SettingsSheet } from './components/settings/SettingsSheet';
import { BudgetProvider, useBudget } from './store/budgetStore';
import { HouseholdView } from './views/HouseholdView';
import { PersonBudgetView } from './views/PersonBudgetView';

const BudgetCanvasApp: React.FC = () => {
  const { config, activeDoc, activeTab } = useBudget();
  const [editorTarget, setEditorTarget] = useState<EditorTarget | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (!config || !activeDoc) {
    return <SetupScreen />;
  }

  return (
    <>
      <AppShell
        onOpenSearch={() => setSearchOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      >
        {activeTab === 'household' ? (
          <HouseholdView onOpenEditor={setEditorTarget} />
        ) : (
          <PersonBudgetView
            personIndex={Number(activeTab)}
            onOpenEditor={setEditorTarget}
          />
        )}
      </AppShell>

      <WhatIfBar />
      <EditBottomSheet target={editorTarget} onClose={() => setEditorTarget(null)} />
      <SearchFilterModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectEdit={(target) => setEditorTarget(target)}
      />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
};

export const App: React.FC = () => (
  <BudgetProvider>
    <BudgetCanvasApp />
  </BudgetProvider>
);

export default App;
