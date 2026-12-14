"""Bake the landing page's run and celebration from the ink rig.

Run python3 -B assets/fitness/ket/Source/stride.py from the repo root.
"""

import json
import math
from pathlib import Path

from ink import A, B, D, F, H, N, U, angle, art, contact
from moves import ins, names, outs, place, sample

# At 180 steps/min, one foot touches down every 20 frames. Start the
# illustration in flight. Wrap the keys so velocities match across the cut.
STEP = 20
CYCLE = 2 * STEP
GROUND_SPEED = 18


def periodic(keys, frame, period):
    extended = [(t + offset, v) for offset in (-period, 0, period) for t, v in keys]
    return sample(extended, frame % period)


# Hip height, spine and head angles. Sink into the supporting leg, extend
# through toe-off, then rise and fall in flight.
body = [
    (0, (209, 67, -6)),
    (5, (197, 63, -9)),
    (11, (212, 66, -5)),
    (15, (226, 69, 0)),
    (18, (222, 68, -2)),
]

# Ankle x, clearance under the sole and shoe angle. Roll off the toe,
# pick the heel up behind the hip and drive the knee through before
# reaching out to catch the next step.
feet = [
    (0, (72, 0, 6)),
    (2, (36, 0, 0)),
    (7, (-54, 0, 0)),
    (10, (-91, 0, -16)),
    (12, (-115, 14, -50)),
    (16, (-149, 57, -105)),
    (20, (-139, 72, -119)),
    (24, (-79, 34, -55)),
    (26, (-39, 35, -34)),
    (28, (3, 61, -18)),
    (32, (74, 65, -9)),
    (35, (124, 78, 22)),
    (37, (106, 48, 24)),
    (39, (84, 14, 15)),
]

# Upper arm and forearm. The hands trail the elbows on the return.
arms = [
    (0, (-39, 49)),
    (4, (-66, 32)),
    (8, (-135, -2)),
    (12, (-189, -89)),
    (16, (-202, -116)),
    (20, (-192, -107)),
    (24, (-148, -32)),
    (28, (-68, 40)),
    (32, (-41, 44)),
    (36, (-27, 60)),
]


def pose(frame):
    height, spine, head = periodic(body, frame, STEP)
    joints = {"spine": spine, "neck": 90 + 0.55 * (spine - 90), "head": head}
    for side, phase, hip in [(".L", frame, 12), (".R", frame + STEP, -12)]:
        x, lift, pitch = periodic(feet, phase, CYCLE)
        # Keep a flat sole fixed to the moving track. Approximate the
        # shoe as a 60-unit radius rocker while it rolls onto the toe.
        if phase % CYCLE <= 10:
            x = 72 - GROUND_SPEED * (phase % CYCLE) - math.radians(pitch) * 60
        ankle = complex(x - hip, contact("L", pitch) + lift - height)
        reach = abs(ankle)
        assert abs(A - B) < reach < A + B, (phase, reach)
        bend = math.degrees(math.acos((A**2 + reach**2 - B**2) / (2 * A * reach)))
        thigh = angle(ankle) + bend
        joints["thigh" + side] = thigh
        joints["shin" + side] = angle(ankle - A * D(thigh))
        joints["shoe" + side] = pitch
        arm, fore = periodic(arms, phase + STEP, CYCLE)
        joints["arm" + side] = arm
        joints["fore" + side] = fore
        joints["hand" + side] = fore
    return complex(0, height), joints


def outline(name):
    # Keep the ink texture at display size. Source vertices are <1 unit apart.
    return "M" + " ".join(f"{p.real:.1f} {p.imag:.1f}" for p in art[name][::3]) + "Z"


def celebration():
    # Play the authored crouch, takeoff, landing and recovery at 30 fps.
    # The last interval holds the ready stance until the next jump.
    index = names.index("Celebrate")
    frames = []
    for entering, keys in [(True, ins[index]), (False, outs[index])]:
        for tick in range(0 if entering else 1, keys[-1][0] + 1):
            parts = place(index, entering, tick)
            hip = next(point for name, point, _ in parts if name == "spine")
            frames.append((hip, {name: angle for name, _, angle in parts}))
    cycle = 72
    times = [f"{tick / cycle:.6f}" for tick in range(len(frames))]
    return tracks(frames + [frames[0]], cycle / 30, ";".join(times + ["1"]))


def tracks(frames, duration, times=None):
    assert frames[0] == frames[-1]

    def joint(name, parent, pivot):
        # Angles are local to the hinge. Unwrap across -180 degrees so a
        # shin passing horizontal never spins round the long way.
        values = []
        for _, angles in frames:
            rotation = angles[name] - angles.get(parent, 0)
            if values:
                rotation = values[-1] + math.remainder(rotation - values[-1], 360)
            values.append(round(rotation, 2))
        assert values[0] == values[-1]
        return dict(pivot=pivot, rotate=";".join(map(str, values)))

    bones = {
        "spine": joint("spine", None, 0),
        "neck": joint("neck", "spine", H),
        "head": joint("head", "neck", N),
    }
    for side, hip in [(".L", 12), (".R", -12)]:
        bones["thigh" + side] = joint("thigh" + side, None, hip)
        bones["shin" + side] = joint("shin" + side, "thigh" + side, A)
        bones["shoe" + side] = joint("shoe" + side, "shin" + side, B)
        bones["arm" + side] = joint("arm" + side, "spine", H)
        bones["fore" + side] = joint("fore" + side, "arm" + side, U)

    return dict(
        duration=duration,
        times=times,
        hips=";".join(f"{hip.real:g} {hip.imag:.2f}" for hip, _ in frames),
        bones=bones,
    )


def bake():
    return dict(
        stepDistance=STEP * GROUND_SPEED,
        wrist=F,
        run=tracks([pose(t + 15) for t in range(CYCLE + 1)], CYCLE / 60),
        jump=celebration(),
        paths={name: outline(name) for name in art if not name.endswith(".shut")},
    )


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[4]
    target = root / "apps/fitness/src/components/landing/stride.json"
    target.write_text(json.dumps(bake(), indent=2) + "\n")
