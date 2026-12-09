import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import type Svg from "react-native-svg";
import { SvgAst, SvgXml, parse } from "react-native-svg";
import type { JsxAST, XmlAST } from "react-native-svg";
import { cardPng } from "./shareCard";

type Size = { width: number; height: number };
type Request = { xml: string; size: Size; resolve: (base64: string) => void; reject: (error: Error) => void };

/**
 * One card being drawn. A card with `<image>` elements is drawn once every
 * image has loaded and the view is laid out; one without, once it's laid out.
 */
type Drawing = {
  id: number;
  request: Request;
  ast: JsxAST | null;
  images: number;
  loaded: number;
  laidOut: boolean;
  timer: ReturnType<typeof setTimeout> | null;
};

/** How long a card waits for its images, such as the route, before it fails. */
const imageWait = 10_000;

const offScreen = () => new Error("The card isn't on screen.");
const notDrawn = () => new Error("The card couldn't be drawn.");

/** What an SVG `<image>` reports once its picture has loaded: the picture's size, 0 when it couldn't load. */
type ImageLoad = { nativeEvent: { source?: { width?: number } } };

/**
 * `xml` as an SVG tree whose `<image>` elements call `loaded` once their
 * picture has loaded, with how many there are.
 */
function watchImages(xml: string, loaded: (ok: boolean) => void) {
  let images = 0;
  const onLoad = (event: ImageLoad) => loaded((event.nativeEvent.source?.width ?? 0) > 0);
  const visit = (node: XmlAST) => {
    if (node.tag === "image") {
      images += 1;
      const Tag = node.Tag;
      node.Tag = function LoadingImage(props) {
        return <Tag {...props} onLoad={onLoad} />;
      };
    }
    for (const child of node.children) if (typeof child !== "string") visit(child);
  };
  const ast = parse(xml, (root) => {
    visit(root);
    return root;
  });
  return { ast, images };
}

/**
 * Draws SVG documents to PNG one at a time, each in a hidden view that is
 * mounted only while it's drawn. `element` holds that view; place it
 * anywhere on screen. `snapshot` resolves to base64 PNG at the screen's
 * scale; `urgent` requests go before the ones waiting. A document with
 * images is drawn once they've loaded, and fails if they don't load in time.
 */
export function useSvgSnapshots() {
  const queue = useRef<Request[]>([]);
  const active = useRef<Drawing | null>(null);
  const mounted = useRef(true);
  const count = useRef(0);
  const svg = useRef<Svg>(null);
  const [shown, setShown] = useState<Drawing | null>(null);
  // `finish` starts the next drawing, which `next` sets up; this holds `next` for it.
  const startNext = useRef(() => {});

  const finish = useCallback((drawing: Drawing, result: { base64: string } | { error: Error }) => {
    if (active.current !== drawing) return;
    if (drawing.timer) clearTimeout(drawing.timer);
    active.current = null;
    if ("base64" in result) drawing.request.resolve(result.base64);
    else drawing.request.reject(result.error);
    startNext.current();
  }, []);

  /** Draws the card once it's laid out and its images have loaded. */
  const capture = useCallback(
    (drawing: Drawing) => {
      if (!drawing.laidOut || drawing.loaded < drawing.images) return;
      // A loaded image is put in place on the main thread just after it reports loading; a second frame lets that land.
      const frames = drawing.images > 0 ? 2 : 1;
      const wait = (left: number) =>
        requestAnimationFrame(() => {
          if (active.current !== drawing || !mounted.current) return;
          if (left > 1) {
            wait(left - 1);
            return;
          }
          cardPng(svg.current, drawing.request.size).then(
            (base64) => finish(drawing, { base64 }),
            (error: Error) => finish(drawing, { error }),
          );
        });
      wait(frames);
    },
    [finish],
  );

  const next = useCallback(() => {
    if (active.current || !mounted.current) return;
    const request = queue.current.shift();
    if (!request) {
      setShown(null);
      return;
    }
    count.current += 1;
    const drawing: Drawing = {
      id: count.current,
      request,
      ast: null,
      images: 0,
      loaded: 0,
      laidOut: false,
      timer: null,
    };
    if (request.xml.includes("<image")) {
      const watched = watchImages(request.xml, (ok) => {
        if (active.current !== drawing) return;
        if (!ok) {
          finish(drawing, { error: notDrawn() });
          return;
        }
        drawing.loaded += 1;
        capture(drawing);
      });
      drawing.ast = watched.ast;
      drawing.images = watched.images;
      drawing.timer = setTimeout(() => finish(drawing, { error: notDrawn() }), imageWait);
    }
    active.current = drawing;
    setShown(drawing);
  }, [finish, capture]);
  startNext.current = next;

  const snapshot = useCallback(
    (xml: string, size: Size, urgent = false) =>
      new Promise<string>((resolve, reject) => {
        if (!mounted.current) {
          reject(offScreen());
          return;
        }
        const request = { xml, size, resolve, reject };
        if (urgent) queue.current.unshift(request);
        else queue.current.push(request);
        next();
      }),
    [next],
  );

  // The view is laid out at its size once it's on screen.
  const laidOut = useCallback(() => {
    const drawing = active.current;
    if (!drawing || drawing.laidOut) return;
    drawing.laidOut = true;
    capture(drawing);
  }, [capture]);

  useEffect(() => {
    mounted.current = true;
    const waiting = queue.current;
    return () => {
      mounted.current = false;
      const drawing = active.current;
      active.current = null;
      if (drawing?.timer) clearTimeout(drawing.timer);
      drawing?.request.reject(offScreen());
      for (const request of waiting.splice(0)) request.reject(offScreen());
    };
  }, []);

  const override = shown ? { ref: svg, ...shown.request.size } : undefined;
  const element = shown ? (
    <View
      key={shown.id}
      className="absolute top-0 left-0 opacity-0"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={laidOut}
    >
      {shown.ast ? (
        <SvgAst ast={shown.ast} override={override} />
      ) : (
        <SvgXml xml={shown.request.xml} override={override} />
      )}
    </View>
  ) : null;

  return { snapshot, element };
}
