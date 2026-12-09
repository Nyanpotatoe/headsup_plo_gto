import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { EngineContext, createEngineClient } from '@/engine';
import { EquityPage } from '@/features/equity';
import { OpponentGallery } from '@/features/opponent';
import { PracticePage } from '@/features/practice';
import { StudyPage } from '@/features/study';
import { Gallery } from '@/ui/Gallery';
import { SolutionProviderRoot, createDefaultProvider } from '@/solutions';
import { AppShell } from './AppShell';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/study" replace />} />
        <Route path="study" element={<StudyPage />} />
        <Route path="practice" element={<PracticePage />} />
        <Route path="equity" element={<EquityPage />} />
        {import.meta.env.DEV && <Route path="__ui" element={<Gallery />} />}
        {import.meta.env.DEV && <Route path="__ui/opponent" element={<OpponentGallery />} />}
      </Route>
    </Routes>
  );
}

export function App() {
  const [provider] = useState(createDefaultProvider);
  const [engine] = useState(createEngineClient);
  return (
    <SolutionProviderRoot provider={provider}>
      <EngineContext.Provider value={engine}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </EngineContext.Provider>
    </SolutionProviderRoot>
  );
}
