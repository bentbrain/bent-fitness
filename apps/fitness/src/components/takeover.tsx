import { createContext, useContext, useLayoutEffect } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

type Takeover = {
  /** The header slot a takeover bar renders into. */
  target: HTMLElement | null;
  /** Tells the shell a bar is shown, so it hides its section tabs. */
  setActive: (active: boolean) => void;
};

/**
 * The app header's takeover slot. While a screen such as a workout in
 * progress shows its own bar here, the shell hides its section tabs.
 */
export const TakeoverContext = createContext<Takeover>({
  target: null,
  setActive: () => undefined,
});

/** Renders its children in the app header in place of the section tabs. */
export function TakeoverBar({ children }: { children: ReactNode }) {
  const { target, setActive } = useContext(TakeoverContext);
  // Before paint, so the tabs and the bar never show together.
  useLayoutEffect(() => {
    setActive(true);
    return () => setActive(false);
  }, [setActive]);
  return target ? createPortal(children, target) : null;
}
