import type { NavigationAction, ParamListBase, Router, StackNavigationState } from "@react-navigation/native";

/** The Week tab's day sheet route. */
const daySheet = "WeekDay";

/**
 * The Week stack's router, with one change: a page of this stack opened
 * from the day sheet replaces the sheet, so the page opens full screen with
 * the tab bar instead of inside the sheet. Sheets from the root stack, such
 * as the exercise guide, still open over it.
 */
export function daySheetRouter<Action extends NavigationAction>(
  original: Router<StackNavigationState<ParamListBase>, Action>,
): Partial<Router<StackNavigationState<ParamListBase>, Action>> {
  return {
    getStateForAction(state, action, options) {
      const top = state.routes[state.index];
      const name = opens(action);
      // The sheet always sits on a page, which stays when the sheet goes.
      if (state.index < 1 || top?.name !== daySheet || !name || name === daySheet || !state.routeNames.includes(name))
        return original.getStateForAction(state, action, options);
      const routes = state.routes.slice(0, state.index);
      return original.getStateForAction({ ...state, routes, index: routes.length - 1 }, action, options);
    },
  };
}

/** The route a navigate or push action opens, if it is one. */
function opens(action: NavigationAction) {
  if (action.type !== "NAVIGATE" && action.type !== "PUSH") return undefined;
  const payload: unknown = action.payload;
  if (typeof payload !== "object" || payload === null || !("name" in payload)) return undefined;
  return typeof payload.name === "string" ? payload.name : undefined;
}
