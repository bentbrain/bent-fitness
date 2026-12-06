import {
  appearanceCopy,
  themeChoices,
  themePreference,
} from "@bent/fitness-contracts/appearance";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { cn } from "@bent/ui/utils";
import { useChangeThemePreference, useThemePreference } from "../theme";

/** A miniature page: a line of text over a volt button, in light or dark. */
function Preview({ scheme }: { scheme: "light" | "dark" }) {
  return (
    <span
      className={cn(
        "grid flex-1 content-start gap-1.5 p-2",
        scheme === "light" ? "bg-ink-foreground" : "bg-ink",
      )}
    >
      <i
        className={cn(
          "block h-1.5 w-8 rounded-full",
          scheme === "light" ? "bg-ink" : "bg-ink-foreground",
        )}
      />
      <i className="block h-3 w-10 rounded-sm bg-volt" />
    </span>
  );
}

/**
 * The Appearance setting as three preview tiles: System shows light and
 * dark side by side. The choice applies at once and stays in this browser.
 */
export function AppearanceTiles() {
  const theme = useThemePreference();
  const changeTheme = useChangeThemePreference();
  return (
    <RadioGroup
      aria-label={appearanceCopy.label}
      value={theme}
      onValueChange={(next, details) => {
        // A choice once made stays made; an agent can't clear it.
        if (next === null) {
          details.cancel();
          return;
        }
        changeTheme(themePreference(String(next)));
      }}
      className="grid grid-cols-3 gap-3"
    >
      {themeChoices.map((choice) => (
        <label
          key={choice.value}
          data-slot="theme-tile"
          className="group grid min-w-0 cursor-pointer gap-1.5"
        >
          <span
            aria-hidden="true"
            className="flex h-16 overflow-hidden rounded-xl ring-2 ring-border transition-shadow group-hover:ring-border-strong group-has-data-checked:ring-emphasis"
          >
            {choice.value === "dark" ? null : <Preview scheme="light" />}
            {choice.value === "light" ? null : <Preview scheme="dark" />}
          </span>
          <span className="flex min-h-6 items-center gap-1.5 text-meta font-semibold">
            <Radio
              value={choice.value}
              className="inline-grid size-4 flex-none cursor-pointer place-items-center rounded-full border border-border-strong bg-card data-checked:border-volt data-checked:bg-volt"
            >
              <RadioIndicator className="size-1.5 rounded-full bg-ink" />
            </Radio>
            {choice.label}
          </span>
        </label>
      ))}
    </RadioGroup>
  );
}
