import { describe, expect, test } from "bun:test";
import {
  daysPerWeekContract,
  defaultSettings,
  settingsSchema,
  storedSettings,
  withSaveHistory,
} from "../src/domain";
import type { Settings } from "../src/domain";
import { appContract, exerciseContract, requiredContract } from "../src/app";
import {
  catalogueEntry,
  equipmentContract,
  equipmentNames,
  equipmentTypes,
  storedEquipment,
} from "../src/catalogue";
import type { EquipmentType } from "../src/catalogue";
import { catalogueMatch } from "../src/custom";
import { guides } from "../src/guides";
import { equipmentExercises, setupEquipment } from "../src/templates";

const base = defaultSettings("2026-11-02", "UTC");
const profile: Settings = {
  ...base,
  experience: "new",
  daysPerWeek: 4,
  availableEquipment: ["dumbbells", "wall-chair-counter"],
};
const at = new Date("2026-12-09T00:00:00Z");

describe("records contract 17", () => {
  test("adds days a week to settings and the wall, chair or counter equipment", () => {
    expect(daysPerWeekContract).toBe(17);
    expect(appContract).toBeGreaterThanOrEqual(daysPerWeekContract);
    expect(equipmentNames["wall-chair-counter"]).toBe("Wall, chair or counter");
    expect(equipmentContract("wall-chair-counter")).toBe(17);
    expect(equipmentContract("dumbbells")).toBe(1);
    expect(storedEquipment(equipmentTypes, 16)).not.toContain(
      "wall-chair-counter",
    );
    expect(storedEquipment(equipmentTypes, 17)).toEqual([...equipmentTypes]);
  });

  test("settings keep from one to seven days a week", () => {
    for (const days of [1, 4, 7])
      expect(
        settingsSchema.safeParse({ ...base, daysPerWeek: days }).success,
      ).toBe(true);
    for (const days of [0, 8, 2.5])
      expect(
        settingsSchema.safeParse({ ...base, daysPerWeek: days }).success,
      ).toBe(false);
  });

  test("settings that use either need contract 17", () => {
    expect(requiredContract({ ...base, experience: "new" })).toBe(3);
    expect(requiredContract({ ...base, daysPerWeek: 3 })).toBe(17);
    expect(
      requiredContract({ ...base, availableEquipment: ["wall-chair-counter"] }),
    ).toBe(17);
    expect(
      requiredContract({
        ...base,
        customExercises: [
          {
            id: "custom-step-down",
            name: "Step-down",
            equipment: ["wall-chair-counter"],
            load: "bodyweight",
            pattern: "lunge",
            muscles: ["quads"],
            mode: "reps",
            side: true,
            sets: 2,
            min: 6,
            max: 10,
            rest: 90,
            setup: "Stand on a low step beside a counter.",
            steps: ["Lower the free heel to the floor."],
            avoid: "Avoid letting the knee cave inward.",
          },
        ],
      }),
    ).toBe(17);
  });

  test("until Fitness stores 17, saves keep neither", () => {
    expect(storedSettings(profile, 16)).toEqual({
      ...base,
      experience: "new",
      availableEquipment: ["dumbbells"],
    });
    expect(requiredContract(storedSettings(profile, 16))).toBe(3);
    expect(storedSettings(profile, 17)).toBe(profile);
    // Settings without them stay the same object.
    const earlier = { ...base, availableEquipment: ["dumbbells" as const] };
    expect(storedSettings(earlier, 16)).toBe(earlier);

    const saved = withSaveHistory(profile, base, 16, at);
    expect(saved).toEqual({
      ...base,
      experience: "new",
      availableEquipment: ["dumbbells"],
    });
    expect(withSaveHistory(profile, base, 17, at)).toMatchObject({
      daysPerWeek: 4,
      availableEquipment: ["dumbbells", "wall-chair-counter"],
    });
  });
});

describe("exercises that need a wall, chair or counter", () => {
  const support = ["wall-sit", "single-leg-calf-raise", "incline-push-up"];

  test("need the equipment and records contract 17", () => {
    for (const id of support) {
      expect(catalogueEntry(id)?.equipment).toEqual(["wall-chair-counter"]);
      expect(exerciseContract(id)).toBe(17);
      expect(guides.find((guide) => guide.id === id)?.video).toBeTruthy();
    }
    const ids = (equipment: EquipmentType[], contract: number) =>
      equipmentExercises(equipment, contract).map(({ id }) => id);
    expect(ids(["wall-chair-counter"], 17)).toEqual(
      expect.arrayContaining(support),
    );
    // The floor alone, or Fitness storing 16, offers none of them.
    for (const id of support) {
      expect(ids([], 17)).not.toContain(id);
      expect(ids(["wall-chair-counter"], 16)).not.toContain(id);
    }
  });

  test("onboarding offers the equipment once Fitness stores 17", () => {
    expect(setupEquipment(16)).not.toContain("wall-chair-counter");
    expect(setupEquipment(17).at(-1)).toBe("wall-chair-counter");
  });

  test("a custom exercise that uses the equipment can switch to the catalogue entry", () => {
    const wallSit = {
      name: "Wall sit",
      mode: "seconds" as const,
      side: false,
      load: "bodyweight" as const,
      equipment: ["wall-chair-counter" as const],
    };
    expect(catalogueMatch(wallSit)?.id).toBe("wall-sit");
    // One written for the floor alone moves differently.
    expect(catalogueMatch({ ...wallSit, equipment: [] })).toBeUndefined();
    expect(
      catalogueMatch({
        name: "Counter push-up",
        mode: "reps",
        side: false,
        load: "bodyweight",
        equipment: ["wall-chair-counter"],
      })?.id,
    ).toBe("incline-push-up");
  });
});
