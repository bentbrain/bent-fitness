import { useEffect, useRef, useState } from "react";
import { cn } from "@bent/ui/utils";
import type { KetExpression } from "@bent/fitness-contracts/ket";
import type {
  KetTouch,
  createKetRenderer,
} from "@bent/fitness-contracts/ket-live";
import neutral from "@bent/fitness-contracts/ket-assets/ket-default.png";
import nudge from "@bent/fitness-contracts/ket-assets/ket-nudge.png";
import focus from "@bent/fitness-contracts/ket-assets/ket-focus.png";
import rest from "@bent/fitness-contracts/ket-assets/ket-rest.png";
import wink from "@bent/fitness-contracts/ket-assets/ket-wink.png";
import celebrate from "@bent/fitness-contracts/ket-assets/ket-celebrate.png";
/** Ket's sizes in pixels, each with its Tailwind size class. */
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

/** Decorative artwork. The surrounding labels carry the state and action. */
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
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = useRef<KetTouch>({ x: 0, y: 0 });
  function resetGaze() {
    look.current.x = 0;
    look.current.y = 0;
  }
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    let current = 0;
    let frame: number | undefined;
    let renderer: ReturnType<typeof createKetRenderer> | undefined;
    let visible = true;
    let start = 0;
    let last = -Infinity;

    function pause() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    }
    function paint(now: number) {
      frame = undefined;
      if (!renderer || !visible) return;
      if (now - last >= 30) {
        renderer.draw((now - start) / 1000, look.current);
        last = now;
      }
      frame = requestAnimationFrame(paint);
    }
    function stop() {
      current++;
      pause();
      renderer?.dispose();
      renderer = undefined;
    }
    async function startDrawing() {
      stop();
      setReady(false);
      if (preference.matches || !surface) return;
      const request = current;
      const gl = surface.getContext("webgl", { alpha: true });
      if (!gl || gl.isContextLost()) return;
      try {
        const { createKetRenderer } =
          await import("@bent/fitness-contracts/ket-live");
        if (request !== current || gl.isContextLost()) return;
        renderer = createKetRenderer(gl, expression, { continuous });
        renderer.draw(0, look.current);
        if (gl.getError() !== gl.NO_ERROR) {
          stop();
          return;
        }
      } catch {
        stop();
        return;
      }
      start = performance.now();
      last = -Infinity;
      setReady(true);
      if (visible) frame = requestAnimationFrame(paint);
    }
    function contextLost(event: Event) {
      event.preventDefault();
      stop();
      setReady(false);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      if (!visible) pause();
      else if (renderer && frame === undefined)
        frame = requestAnimationFrame(paint);
    });
    observer.observe(surface);
    preference.addEventListener("change", startDrawing);
    surface.addEventListener("webglcontextlost", contextLost);
    surface.addEventListener("webglcontextrestored", startDrawing);
    void startDrawing();
    return () => {
      stop();
      observer.disconnect();
      preference.removeEventListener("change", startDrawing);
      surface.removeEventListener("webglcontextlost", contextLost);
      surface.removeEventListener("webglcontextrestored", startDrawing);
    };
  }, [expression, continuous]);

  return (
    <span
      data-slot="ket"
      className={cn(
        "relative inline-flex flex-none [&>canvas]:absolute [&>canvas]:inset-0 [&>canvas]:size-full [&>canvas]:touch-pan-y",
        sizes[size],
        className,
      )}
    >
      <span hidden={ready} className="absolute inset-0">
        {children}
      </span>
      <canvas
        ref={canvas}
        data-slot="ket-animation"
        width={size * 2}
        height={size * 2}
        data-ket-live={expression}
        aria-hidden="true"
        className={ready ? "visible" : "invisible"}
        onPointerDown={(event) => {
          if (event.button === 0) look.current.patAt = performance.now();
        }}
        onPointerMove={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          look.current = {
            ...look.current,
            x: (2 * (event.clientX - bounds.left)) / bounds.width - 1,
            y: (2 * (event.clientY - bounds.top)) / bounds.height - 1,
          };
        }}
        onPointerLeave={resetGaze}
        onPointerUp={(event) => {
          if (event.pointerType !== "mouse") resetGaze();
        }}
        onPointerCancel={resetGaze}
      />
    </span>
  );
}
