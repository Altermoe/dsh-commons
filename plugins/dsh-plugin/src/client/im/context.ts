/**
 * React context for the community-IM surface.
 *
 * Screens never receive data through props beyond their route argument: the
 * shell owns the reducer, navigation stack and overlays, and hands the whole
 * app state down through this context. That keeps cross-screen actions (open a
 * profile from a chat, jump to a message from search) uniform.
 * @module
 */

import { createContext, useContext } from 'react';
import type { ImAppContextValue } from './nav.js';

/** Context value; populated by `ImApp` before any screen renders. */
export const ImAppContext = createContext<ImAppContextValue | null>(null);

/** Read the shell context; throws when a screen renders outside `ImApp`. */
export function useImApp(): ImAppContextValue {
  const value = useContext(ImAppContext);
  if (value === null) {
    throw new Error('community IM screen rendered outside ImApp');
  }
  return value;
}
