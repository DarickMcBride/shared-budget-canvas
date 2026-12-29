import React, { useState } from 'react';
import { SetupScreen } from './components/auth/SetupScreen';
import { EditBottomSheet, type EditorTarget } from './components/editors/EditBottomSheet';
import { AppShell } from './components/layout/AppShell';
import { WhatIfBar } from './components/sandbox/WhatIfBar';
import { SearchFilterModal } from './components/search/SearchFilterModal';
import { SettingsSheet } from './components/settings/SettingsSheet';
import { BudgetProvider, useBudget } from './store/budgetStore';
import { HouseholdView } from './views/HouseholdView';
import type { BudgetDocument } from './engine/types';
import { PersonBudgetView } from './views/PersonBudgetView';

const BudgetCanvasApp: React.FC = () => {
  const { config, activeDoc } = useBudget();
  return config && activeDoc ? <ConnectedCanvas /> : <SetupScreen />;
};

const ConnectedCanvas: React.FC = () => {
  const { activeDoc, activeTab } = useBudget();
  const [edit, setEdit] = useState<{ target: EditorTarget; openedFrom: BudgetDocument } | null>(null);
  function openEditor(target: EditorTarget) {
    if (activeDoc) setEdit({ target, openedFrom: activeDoc });
  }
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <>
      <AppShell
        onOpenSearch={() => setSearchOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      >
        {activeTab === 'household' ? (
          <HouseholdView onOpenEditor={openEditor} />
        ) : (
          <PersonBudgetView
            key={activeTab}
            personIndex={Number(activeTab)}
            onOpenEditor={openEditor}
          />
        )}
      </AppShell>

      <WhatIfBar />
      {edit && <EditBottomSheet target={edit.target} openedFrom={edit.openedFrom} onClose={() => setEdit(null)} />}
      <SearchFilterModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectEdit={openEditor}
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
