import { useEffect, useRef, useState } from "react";
import { cn } from "@bent/ui/utils";
import type { KetExpression } from "@bent/fitness-contracts/ket";
import type {
  createKetAnimation,
  ketParts,
  ketView,
} from "@bent/fitness-contracts/ket-live";
import neutral from "@bent/fitness-contracts/ket-assets/ket-default.png";
import nudge from "@bent/fitness-contracts/ket-assets/ket-nudge.png";
import focus from "@bent/fitness-contracts/ket-assets/ket-focus.png";
import rest from "@bent/fitness-contracts/ket-assets/ket-rest.png";
import celebrate from "@bent/fitness-contracts/ket-assets/ket-celebrate.png";
import wink from "./ket-wink.png";

/** The animation module, loaded once motion is allowed. */
type Live = {
  createKetAnimation: typeof createKetAnimation;
  ketParts: typeof ketParts;
  ketView: typeof ketView;
};
type Animation = ReturnType<typeof createKetAnimation>;
type Parts = ReturnType<typeof ketParts>;

/** Bounce's sizes in pixels, each with its Tailwind size class. */
const sizes = {
  28: "size-7",
  36: "size-9",
  40: "size-10",
  48: "size-12",
  68: "size-17",
  104: "size-26",
  112: "size-28",
  148: "size-37",
};
type KetSize = keyof typeof sizes;

const assets: Record<KetExpression, string> = {
  default: neutral,
  nudge,
  focus,
  rest,
  wink,
  celebrate,
};

/**
 * Bounce, the Fitness mascot. Decorative artwork: the surrounding labels
 * carry the state and action. With `motion`, Bounce moves between poses
 * through its drawn actions and blinks, unless the system asks for reduced
 * motion; a click or tap makes it jump.
 */
export function Ket({
  expression = "default",
  size = 28,
  motion = false,
  continuous = false,
  className,
}: {
  expression?: KetExpression;
  size?: KetSize;
  motion?: boolean;
  continuous?: boolean;
  className?: string;
}) {
  const root = cn(
    "inline-block flex-none align-middle",
    sizes[size],
    className,
  );
  const image = (
    <img
      data-slot={motion ? "ket-image" : "ket"}
      className={motion ? "block size-full" : root}
      data-ket={expression}
      src={assets[expression]}
      width={size}
      height={size}
      alt=""
    />
  );
  return motion ? (
    <LiveKet
      expression={expression}
      size={size}
      continuous={continuous}
      className={className}
    >
      {image}
    </LiveKet>
  ) : (
    image
  );
}

function usePrefersMotion() {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setAllowed(!preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  return allowed;
}

function draw(paths: HTMLCollection, parts: Parts) {
  parts.forEach((part, index) => {
    const path = paths.item(index);
    if (!path) return;
    if (path.getAttribute("d") !== part.d) path.setAttribute("d", part.d);
    path.setAttribute("transform", part.transform);
  });
}

function LiveKet({
  expression,
  size,
  continuous,
  className,
  children,
}: {
  expression: KetExpression;
  size: KetSize;
  continuous: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const allowed = usePrefersMotion();
  const [loaded, setLoaded] = useState<{
    module: Live;
    animation: Animation;
  }>();
  // With reduced motion, the still shows and the animation stops.
  const live = allowed ? loaded : undefined;
  const figure = useRef<SVGGElement>(null);
  const wake = useRef<() => void>(undefined);
  const latest = useRef(expression);
  useEffect(() => {
    latest.current = expression;
  }, [expression]);

  useEffect(() => {
    if (!allowed) return;
    let current = true;
    import("@bent/fitness-contracts/ket-live").then(
      (module) => {
        if (!current) return;
        const animation = module.createKetAnimation(latest.current, {
          continuous,
        });
        animation.advance(performance.now());
        setLoaded({ module, animation });
      },
      // The still stays when the animation can't load.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [allowed, continuous]);

  useEffect(() => {
    const animation = live?.animation;
    if (!animation) return;
    animation.advance(performance.now());
    animation.go(expression);
    wake.current?.();
  }, [live, expression]);

  useEffect(() => {
    const group = figure.current;
    if (!live || !group) return;
    const { module, animation } = live;
    let frame: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let visible = true;

    function pause() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(timer);
      frame = timer = undefined;
    }
    function paint(now: number) {
      frame = undefined;
      if (animation.advance(now) && group)
        draw(
          group.children,
          module.ketParts(animation.frame(), animation.shut(now)),
        );
      schedule(now);
    }
    function schedule(now: number) {
      if (!visible) return;
      const wait = animation.idle(now);
      // Between blinks, sleep instead of drawing frames that don't change.
      if (wait > 100)
        timer = setTimeout(() => {
          timer = undefined;
          frame = requestAnimationFrame(paint);
        }, wait - 50);
      else frame = requestAnimationFrame(paint);
    }
    wake.current = () => {
      pause();
      frame = requestAnimationFrame(paint);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      if (!visible) pause();
      else wake.current?.();
    });
    observer.observe(group);
    wake.current();
    return () => {
      wake.current = undefined;
      pause();
      observer.disconnect();
    };
  }, [live]);

  const parts = live?.module.ketParts(live.animation.frame());
  const view = live?.module.ketView;
  return (
    <span
      data-slot="ket"
      className={cn(
        "relative inline-flex flex-none [&>svg]:absolute [&>svg]:inset-0 [&>svg]:size-full [&>svg]:touch-pan-y",
        sizes[size],
        className,
      )}
    >
      <span hidden={Boolean(live)} className="absolute inset-0">
        {children}
      </span>
      {live && parts && view && (
        <svg
          data-slot="ket-animation"
          data-ket-live={expression}
          viewBox={`0 0 ${view.size} ${view.size}`}
          aria-hidden="true"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            live.animation.advance(performance.now());
            live.animation.pat();
            wake.current?.();
          }}
        >
          <rect
            width={view.size}
            height={view.size}
            rx={view.radius}
            fill={view.tile}
          />
          <g ref={figure} transform={view.origin}>
            {parts.map((part) => (
              <path
                key={part.slot}
                d={part.d}
                transform={part.transform}
                fill={part.fill}
              />
            ))}
          </g>
        </svg>
      )}
    </span>
  );
}
