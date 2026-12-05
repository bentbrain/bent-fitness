import { pageRoute } from "../../navigation/options";
import { SearchScreen } from "./SearchScreen";

/** The Search tab: the command bar's results on iPhone. */
export const searchScreens = {
  Search: { screen: SearchScreen, options: { ...pageRoute("Search"), headerLargeTitle: true } },
};
