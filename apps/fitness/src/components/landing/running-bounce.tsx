import type { ReactNode } from "react";
import stride from "./stride.json";

// The ink rig and the track share one clock. Each stride covers two steps.
export const strideDuration = `${stride.frames / 60}s`;
export const stepDistance = 198;
const scale = stepDistance / stride.stepDistance;

function Bone({
  name,
  children,
}: {
  name: keyof typeof stride.bones;
  children?: ReactNode;
}) {
  const { pivot, rotate } = stride.bones[name];
  const drawing = name === "shoe.R" ? "shoe.L" : name;
  return (
    <g
      transform={`translate(${pivot} 0)`}
      className={
        name === "thigh.L" || name === "arm.L" ? "opacity-75" : undefined
      }
    >
      <g data-bone={name}>
        <animateTransform
          attributeName="transform"
          type="rotate"
          values={rotate}
          dur={strideDuration}
          repeatCount="indefinite"
        />
        <path d={stride.paths[drawing]} />
        {children}
      </g>
    </g>
  );
}

const sides = ["L", "R"] as const;

/** The same local pivots and rotations as the Blender armature. */
export function RunningBounce() {
  return (
    <g
      transform={`translate(353 400) scale(${scale} ${-scale})`}
      className="fill-graphite"
    >
      <g>
        <animateTransform
          attributeName="transform"
          type="translate"
          values={stride.hips}
          dur={strideDuration}
          repeatCount="indefinite"
        />
        {sides.map((side) => (
          <Bone key={side} name={`thigh.${side}`}>
            <Bone name={`shin.${side}`}>
              <Bone name={`shoe.${side}`} />
            </Bone>
          </Bone>
        ))}
        <Bone name="spine">
          {sides.map((side) => (
            <Bone key={side} name={`arm.${side}`}>
              <Bone name={`fore.${side}`}>
                <path
                  transform={`translate(${stride.wrist} 0)`}
                  d={stride.paths[`hand.${side}`]}
                />
              </Bone>
            </Bone>
          ))}
          <Bone name="neck">
            <Bone name="head">
              <path
                className="fill-volt"
                d={stride.paths["eye.L"] + stride.paths["eye.R"]}
              />
            </Bone>
          </Bone>
        </Bone>
      </g>
    </g>
  );
}
