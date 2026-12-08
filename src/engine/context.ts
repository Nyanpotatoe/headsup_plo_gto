/* The engine client the UI reads; App mounts the real one. */
import { createContext, useContext } from 'react';
import { engineUnavailable, type EngineClient } from './types';

export const EngineContext = createContext<EngineClient>(engineUnavailable);

export function useEngineClient(): EngineClient {
  return useContext(EngineContext);
}
