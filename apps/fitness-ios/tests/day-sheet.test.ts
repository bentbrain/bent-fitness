import { describe, expect, test } from "bun:test";
import type { NavigationAction, ParamListBase, Router, StackNavigationState } from "@react-navigation/native";
import { daySheetDetents, daySheetRouter } from "../src/screens/week/router";

type State = StackNavigationState<ParamListBase>;

const routeNames = ["Week", "WeekDay", "Plan", "Run", "Workout", "Schedule"];

function stack(...names: string[]): State {
  return {
    type: "stack",
    key: "week-stack",
    stale: false,
    index: names.length - 1,
    routeNames,
    routes: names.map((name) => ({ key: `${name}-key`, name })),
    preloadedRoutes: [],
  };
}

/** The Week stack's router over a stand-in that reports the state it was given. */
function router() {
  const given: State[] = [];
  const original = {
    getStateForAction: (state: State) => {
      given.push(state);
      return state;
    },
  } as unknown as Router<State, NavigationAction>;
  const { getStateForAction } = daySheetRouter(original);
  const options = { routeNames, routeParamList: {}, routeGetIdList: {} };
  return {
    names: (state: State, action: NavigationAction) => {
      getStateForAction?.(state, action, options);
      return given.at(-1)?.routes.map(({ name }) => name);
    },
  };
}

const navigate = (name: string): NavigationAction => ({ type: "NAVIGATE", payload: { name } });

describe("the Week stack with the day sheet open", () => {
  test("a page of the stack replaces the sheet", () => {
    const { names } = router();
    expect(names(stack("Week", "WeekDay"), navigate("Plan"))).toEqual(["Week"]);
    expect(names(stack("Week", "WeekDay"), { type: "PUSH", payload: { name: "Run" } })).toEqual(["Week"]);
  });

  test("a sheet from the root stack opens over it", () => {
    const { names } = router();
    expect(names(stack("Week", "WeekDay"), navigate("ExerciseGuide"))).toEqual(["Week", "WeekDay"]);
    expect(names(stack("Week", "WeekDay"), navigate("DateCalendar"))).toEqual(["Week", "WeekDay"]);
  });

  test("closing and other actions reach the stack unchanged", () => {
    const { names } = router();
    expect(names(stack("Week", "WeekDay"), { type: "POP", payload: { count: 1 } })).toEqual(["Week", "WeekDay"]);
    expect(names(stack("Week", "WeekDay"), navigate("WeekDay"))).toEqual(["Week", "WeekDay"]);
  });

  test("a stack holding only the sheet reaches the stack unchanged", () => {
    const { names } = router();
    expect(names(stack("WeekDay"), navigate("Week"))).toEqual(["WeekDay"]);
  });

  test("pages opened without the sheet keep the stack", () => {
    const { names } = router();
    expect(names(stack("Week", "Plan"), navigate("Run"))).toEqual(["Week", "Plan"]);
  });
});

describe("day sheet heights", () => {
  test("standard text sizes open the sheet at 62%", () => {
    expect(daySheetDetents(874, 1)).toEqual([0.62, 1]);
    expect(daySheetDetents(667, 1.5)).toEqual([0.62, 1]);
  });

  test("accessibility text sizes open it lower, and lower still on short windows", () => {
    expect(daySheetDetents(874, 1.6)).toEqual([0.4, 1]);
    expect(daySheetDetents(678, 3.1)).toEqual([0.35, 1]);
  });
});
