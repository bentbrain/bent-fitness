import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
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

/**
 * The state of a frame's takeover slot. `opening` is the bar the page opens
 * with, if it has one. A bar fills the slot through a portal once the slot
 * is in the document, so until then, as on the server, the slot shows
 * `opening` in place and the frame lays out as the page will.
 */
export function useTakeoverSlot(opening: ReactNode) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(false);
  const context = useMemo(() => ({ target, setActive }), [target]);
  const placeholder = target === null ? opening : null;
  return {
    context,
    /** Whether a bar fills the slot, or will once the page draws it. */
    active: active || Boolean(placeholder),
    /** The slot element's ref. */
    ref: setTarget,
    /** What the slot shows before a bar can fill it. */
    placeholder,
  };
}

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
