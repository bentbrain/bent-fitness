import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import type Svg from "react-native-svg";
import { SvgXml } from "react-native-svg";
import { cardPng } from "./shareCard";

type Size = { width: number; height: number };
type Request = { xml: string; size: Size; resolve: (base64: string) => void; reject: (error: Error) => void };

/**
 * Draws SVG documents to PNG one at a time, each in a hidden view that is
 * mounted only while it's drawn. `element` holds that view; place it
 * anywhere on screen. `snapshot` resolves to base64 PNG at the screen's
 * scale; `urgent` requests go before the ones waiting.
 */
export function useSvgSnapshots() {
  const queue = useRef<Request[]>([]);
  const active = useRef<Request | null>(null);
  const mounted = useRef(true);
  const count = useRef(0);
  const svg = useRef<Svg>(null);
  const [shown, setShown] = useState<{ id: number; xml: string; size: Size } | null>(null);

  const next = useCallback(() => {
    if (active.current || !mounted.current) return;
    const request = queue.current.shift();
    active.current = request ?? null;
    count.current += 1;
    setShown(request ? { id: count.current, xml: request.xml, size: request.size } : null);
  }, []);

  const snapshot = useCallback(
    (xml: string, size: Size, urgent = false) =>
      new Promise<string>((resolve, reject) => {
        if (!mounted.current) {
          reject(new Error("The card isn't on screen."));
          return;
        }
        const request = { xml, size, resolve, reject };
        if (urgent) queue.current.unshift(request);
        else queue.current.push(request);
        next();
      }),
    [next],
  );

  // The view is laid out at its size once it's on screen; it's drawn on the next frame.
  const draw = useCallback(() => {
    requestAnimationFrame(() => {
      const request = active.current;
      if (!request || !mounted.current) return;
      cardPng(svg.current, request.size)
        .then(request.resolve, request.reject)
        .finally(() => {
          active.current = null;
          next();
        });
    });
  }, [next]);

  useEffect(() => {
    mounted.current = true;
    const waiting = queue.current;
    return () => {
      mounted.current = false;
      const stopped = new Error("The card isn't on screen.");
      active.current?.reject(stopped);
      for (const request of waiting.splice(0)) request.reject(stopped);
      active.current = null;
    };
  }, []);

  const element = shown ? (
    <View
      key={shown.id}
      className="absolute top-0 left-0 opacity-0"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={draw}
    >
      <SvgXml xml={shown.xml} override={{ ref: svg, ...shown.size }} />
    </View>
  ) : null;

  return { snapshot, element };
}
