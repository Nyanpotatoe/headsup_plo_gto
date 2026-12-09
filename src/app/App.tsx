import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { EngineContext, createEngineClient, createEngineProvider } from '@/engine';
import type { EngineClient } from '@/engine';
import { EquityPage } from '@/features/equity';
import { OpponentGallery } from '@/features/opponent';
import { PracticePage } from '@/features/practice';
import { StudyPage } from '@/features/study';
import { Gallery } from '@/ui/Gallery';
import { SolutionProviderRoot, createDefaultProvider } from '@/solutions';
import type { SolutionProvider } from '@/solutions';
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

interface Chosen {
  provider: SolutionProvider;
  /** Why the engine is not in use, when it should have been. */
  notice: string | null;
}

/** The desktop app answers from the engine; the browser, or a desktop whose engine fails to load, from the mock. */
function useProvider(engine: EngineClient): Chosen | null {
  const [chosen, setChosen] = useState<Chosen | null>(() =>
    engine.available ? null : { provider: createDefaultProvider(), notice: null },
  );
  useEffect(() => {
    if (!engine.available) return;
    let live = true;
    let engineProvider: ReturnType<typeof createEngineProvider> | null = null;
    engine.info().then(
      () => {
        if (!live) return;
        engineProvider = createEngineProvider(engine);
        setChosen({ provider: engineProvider, notice: null });
      },
      (reason: unknown) => {
        if (!live) return;
        const why = reason instanceof Error ? reason.message : String(reason);
        setChosen({
          provider: createDefaultProvider(),
          notice: `The engine did not load (${why}). Study and Practice use the built-in approximation instead.`,
        });
      },
    );
    return () => {
      live = false;
      engineProvider?.dispose();
    };
  }, [engine]);
  return chosen;
}

export function App() {
  const [engine] = useState(createEngineClient);
  const chosen = useProvider(engine);
  if (!chosen) return <p className="p-6 text-sm text-text-muted">Starting the engine�</p>;
  return (
    <SolutionProviderRoot provider={chosen.provider}>
      <EngineContext.Provider value={engine}>
        <div className="flex h-full flex-col">
          {chosen.notice && (
            <p
              role="alert"
              className="shrink-0 border-b border-border bg-surface px-3 py-1 text-xs text-warning"
            >
              {chosen.notice}
            </p>
          )}
          <div className="min-h-0 flex-1">
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </div>
        </div>
      </EngineContext.Provider>
    </SolutionProviderRoot>
  );
}
