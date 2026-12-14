import type { ReactNode } from "react";
import rig from "./stride.json";

// The ink rig and the track share one clock. Each stride covers two steps.
export const strideDuration = `${rig.run.duration}s`;
export const stepDistance = 198;
const scale = stepDistance / rig.stepDistance;
const sides = ["L", "R"] as const;

/** Both actions use the ink rig's local pivots and joint rotations. */
export function BounceRig({ action }: { action: "run" | "jump" }) {
  const clip = rig[action];
  const timing = {
    dur: `${clip.duration}s`,
    keyTimes: clip.times ?? undefined,
    repeatCount: "indefinite",
  };
  const running = action === "run";

  // Use the first articulated pose before the browser starts the SVG clock.
  function bone(name: keyof typeof clip.bones, children?: ReactNode) {
    const { pivot, rotate } = clip.bones[name];
    // Both shoes point forward in profile. The jump faces the viewer.
    const drawing = running && name === "shoe.R" ? "shoe.L" : name;
    const far = running && (name === "thigh.L" || name === "arm.L");
    return (
      <g
        key={name}
        transform={`translate(${pivot} 0)`}
        className={far ? "opacity-75" : undefined}
      >
        <g data-bone={name} transform={`rotate(${rotate.split(";", 1)[0]})`}>
          <animateTransform
            attributeName="transform"
            type="rotate"
            values={rotate}
            {...timing}
          />
          <path d={rig.paths[drawing]} />
          {children}
        </g>
      </g>
    );
  }

  return (
    <g
      data-slot="bounce-rig"
      transform={
        running
          ? `translate(353 400) scale(${scale} ${-scale})`
          : "translate(209 462) scale(.9 -.9)"
      }
      className="fill-graphite"
    >
      <g transform={`translate(${clip.hips.split(";", 1)[0]})`}>
        <animateTransform
          attributeName="transform"
          type="translate"
          values={clip.hips}
          {...timing}
        />
        {sides.map((side) =>
          bone(`thigh.${side}`, bone(`shin.${side}`, bone(`shoe.${side}`))),
        )}
        {bone(
          "spine",
          <>
            {sides.map((side) =>
              bone(
                `arm.${side}`,
                bone(
                  `fore.${side}`,
                  <path
                    transform={`translate(${rig.wrist} 0)`}
                    d={rig.paths[`hand.${side}`]}
                  />,
                ),
              ),
            )}
            {bone(
              "neck",
              bone(
                "head",
                <path
                  className="fill-volt"
                  d={rig.paths["eye.L"] + rig.paths["eye.R"]}
                />,
              ),
            )}
          </>,
        )}
      </g>
    </g>
  );
}
