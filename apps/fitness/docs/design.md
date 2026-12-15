# Design

Use **byo.fitness** in lowercase, with a full stop and no spaces. The website and iPhone app share the Telemetry palette and spacing scale. The website uses Tailwind CSS, UI SDK through `@bent/ui/sdk/*` and the components in `src/components/ui`.

## Identity

Set the wordmark in Space Grotesk Bold with tracking of −0.052em. Use graphite on light and cyan backgrounds. On graphite, use snow with a cyan full stop. The outlined wordmark in `packages/fitness-contracts/src/wordmark.json` keeps its shape in exported cards.

Use the running silhouette in `apps/fitness/public/icon.svg` for the app icon. Keep the irregular edges and both eye openings clear. The square masters for Apple platforms fill the tile edge to edge. Run `bun assets/fitness/render-brand.mjs` at the repository root to export the icons and social preview.

Use the running pose by default, including missed days. In Week, Bounce waves on planned days, leans forward during an active workout, reclines on rest days and celebrates completed sessions. Use the celebration in History with the workout completion notice. The guides header on larger screens uses the winking pose.

Animate Bounce with the ink rig or frames exported from it. Keep the character's outline and proportions consistent as the joints move. A still illustration stays still. This rule also applies to wrappers around the artwork. Use the still pose whenever Reduce Motion is on.

Play the transition on each visit to a page with Bounce. When two pages share a pose, Bounce plants both feet and returns to that pose. Start each visit from the drawing already on screen: iPhone tabs appear before the app hears about the switch, so a title out of view takes the pose Bounce comes to rest in on the visible page. Keep the current pose when the iPhone title changes size during a scroll.

Place Bounce directly on the surface with a transparent background. Use graphite with cyan eyes on light surfaces and cyan with graphite eyes on dark surfaces, including the Week card in both themes. Reserve the cyan square for the app icon. In Week, a tap or click makes an animated Bounce jump and return to the current pose. With reduced motion, show the still pose.

On the signed-out homepage, use the two-step run beside the pace display. Keep the track moving at the speed of the planted foot. The arms swing opposite the legs, with the far limbs in lighter ink. In **Plan your first week**, use the celebration from the same rig. Bounce bends both knees with feet planted, pushes off, raises both arms and lands with bent knees. Run `python3 -B assets/fitness/ket/Source/stride.py` from the repository root to regenerate the joint rotations and ink outlines.

## Palette

- **Cyan** `#50e7f5` fills primary buttons, active navigation items and progress bars. Put graphite text and icons on it. The token named `volt` carries this colour.
- **Graphite** `#10151a` is the light theme's text colour and the dark theme's page background.
- **Snow** `#f4f9fa` is the light theme's page background and the dark theme's text colour.
- **Slate** `#a7b6bd` carries secondary details on dark panels.

For emphasis, use graphite text on light backgrounds and cyan on dark backgrounds.

Status colours keep their meaning on both platforms: done is green, missed is orange, planned uses `emphasis`, and run zones use the `run-*` colours.

### Tokens

`src/styles.css` defines every token as a CSS variable with shadcn names, with light values in `:root` and dark values in its `@variant dark` block. Tailwind exposes each one as a colour, so `bg-card`, `text-muted-foreground` and `border-ink-border` work everywhere. The iPhone app's `global.css` holds the same values, and `apps/fitness-ios/tests/theme.test.ts` fails when the two differ.

| Website token                                                                           | iPhone token                                                               | Role                                                                                     |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `background`                                                                            | `screen`                                                                   | Page background                                                                          |
| `foreground`                                                                            | `foreground`                                                               | Body text                                                                                |
| `card`, `card-foreground`                                                               | `card`                                                                     | Cards, sheets and fields                                                                 |
| `popover`                                                                               |                                                                            | Menus and popups                                                                         |
| `primary`, `primary-foreground`                                                         | `volt`, `volt-foreground`                                                  | cyan fill with ink text: primary buttons, selected segments, checked boxes               |
| `secondary`, `secondary-foreground`                                                     | `foreground-secondary`                                                     | Segment tracks and secondary text                                                        |
| `muted`, `muted-foreground`                                                             | `card-alt`, `foreground-muted`                                             | Quiet surfaces and meta text                                                             |
| `accent`, `accent-foreground`, `accent-border`                                          | `primary-soft`, `primary-line`                                             | Tinted cyan surfaces and hover states                                                    |
| `emphasis`, `emphasis-foreground`                                                       | `primary`, `primary-foreground`                                            | Coloured text and marks that must read on the page: ink in light mode, cyan in dark mode |
| `ink`, `ink-foreground`, `ink-muted`, `ink-border`                                      | `ink`, `ink-foreground`, `ink-muted`, `ink-border`                         | Hero panels and dark surfaces                                                            |
| `border`, `border-strong`                                                               | `border`, `border-strong`                                                  | Dividers and outlines                                                                    |
| `input`                                                                                 |                                                                            | Field borders                                                                            |
| `ring`, `ring-offset`                                                                   |                                                                            | Focus outline: ink with a cyan band in light mode, cyan in dark mode                     |
| `chart-1` to `chart-5`                                                                  | `chart`                                                                    | Chart marks. `chart-1` is the main series                                                |
| `meter-track`, `meter-fill`                                                             | `meter-track`, `meter-fill`                                                | Progress bars: cyan on an ink track                                                      |
| `done`, `done-foreground`, `done-soft`, `done-soft-foreground`, `done-border`           | `done`, `on-done`, `done-soft`, `done-foreground`, `done-border`           | Completed                                                                                |
| `missed`, `missed-foreground`, `missed-soft`, `missed-soft-foreground`, `missed-border` | `missed`, `on-missed`, `missed-soft`, `missed-foreground`, `missed-border` | Missed                                                                                   |
| `kcal`, `kcal-over`, `protein`, `protein-reached`, `ring-fade`                          | `kcal`, `kcal-over`, `protein`, `protein-reached`, `ring-fade`             | Food rings for each state, and the page colour their laps fade from                      |
| `kcal-text`, `kcal-over-text`                                                           | `kcal-text`, `kcal-over-text`                                              | Small text in the calorie ring's colour                                                  |
| `pending`                                                                               | `pending`                                                                  | Saving or offline                                                                        |
| `destructive`                                                                           | `danger`                                                                   | Deleting and errors                                                                      |
| `run-warmup` … `run-other`                                                              | `run-warmup` … `run-other`                                                 | Run step zones                                                                           |

In shadcn's naming, `X-foreground` is the colour for text on an `X` background. A `*-soft-foreground` colour is text on the matching soft surface, and it also reads on the page and on cards.

### Contrast

Use a contrast ratio of at least 4.5:1 for body text and 3:1 for large text, icons, focus outlines and chart marks.

| Foreground               | Background    | Use      | Light  | Dark   |
| ------------------------ | ------------- | -------- | ------ | ------ |
| `foreground`             | `background`  | text     | 17.3:1 | 17.3:1 |
| `foreground`             | `card`        | text     | 18.4:1 | 15.2:1 |
| `muted-foreground`       | `background`  | text     | 5.7:1  | 8.8:1  |
| `muted-foreground`       | `card`        | text     | 6.0:1  | 7.7:1  |
| `muted-foreground`       | `muted`       | text     | 5.4:1  | 6.8:1  |
| `secondary-foreground`   | `secondary`   | text     | 8.6:1  | 9.5:1  |
| `secondary-foreground`   | `card`        | text     | 10.2:1 | 11.6:1 |
| `primary-foreground`     | `primary`     | text     | 12.3:1 | 12.3:1 |
| `emphasis-foreground`    | `emphasis`    | text     | 12.3:1 | 12.3:1 |
| `emphasis`               | `background`  | text     | 17.3:1 | 12.3:1 |
| `emphasis`               | `card`        | text     | 18.4:1 | 10.8:1 |
| `ink-foreground`         | `ink`         | text     | 17.3:1 | 15.2:1 |
| `ink-muted`              | `ink`         | text     | 8.8:1  | 7.7:1  |
| `volt`                   | `ink`         | text     | 12.3:1 | 10.8:1 |
| `accent-foreground`      | `accent`      | text     | 16.4:1 | 10.1:1 |
| `done-soft-foreground`   | `done-soft`   | text     | 5.2:1  | 8.5:1  |
| `missed-soft-foreground` | `missed-soft` | text     | 5.5:1  | 7.8:1  |
| `destructive`            | `card`        | text     | 5.6:1  | 5.8:1  |
| `done-foreground`        | `done`        | icon     | 5.0:1  | 8.8:1  |
| `missed-foreground`      | `missed`      | icon     | 4.3:1  | 8.0:1  |
| `input`                  | `card`        | border   | 3.9:1  | 4.0:1  |
| `ring`                   | `background`  | focus    | 17.3:1 | 12.3:1 |
| `chart-1`                | `card`        | chart    | 5.6:1  | 10.8:1 |
| `meter-fill`             | `meter-track` | meter    | 12.3:1 | 8.0:1  |
| `meter-fill`             | `card`        | meter    | 1.5:1  | 10.8:1 |
| `done`                   | `card`        | status   | 5.0:1  | 8.0:1  |
| `missed`                 | `card`        | status   | 4.3:1  | 6.9:1  |
| `kcal`                   | `background`  | ring     | 3.8:1  | 8.6:1  |
| `kcal`                   | `card`        | ring     | 4.0:1  | 7.5:1  |
| `kcal-over`              | `background`  | ring     | 4.4:1  | 6.8:1  |
| `kcal-over`              | `card`        | ring     | 4.7:1  | 6.0:1  |
| `kcal-text`              | `background`  | text     | 5.4:1  | 8.6:1  |
| `kcal-text`              | `card`        | text     | 5.7:1  | 7.5:1  |
| `kcal-over-text`         | `background`  | text     | 5.9:1  | 6.8:1  |
| `kcal-over-text`         | `card`        | text     | 6.3:1  | 6.0:1  |
| `protein`                | `background`  | ring     | 4.7:1  | 9.2:1  |
| `protein`                | `card`        | ring     | 5.0:1  | 8.1:1  |
| `protein-reached`        | `background`  | ring     | 4.7:1  | 9.1:1  |
| `protein-reached`        | `card`        | ring     | 5.0:1  | 8.0:1  |
| `chart-4`                | `card`        | chart    | 4.1:1  | 7.5:1  |
| `chart-5`                | `card`        | chart    | 5.0:1  | 7.5:1  |
| `run-warmup`             | `muted`       | run step | 4.2:1  | 5.0:1  |
| `run-recovery`           | `muted`       | run step | 3.7:1  | 6.7:1  |
| `run-easy`               | `muted`       | run step | 8.7:1  | 7.4:1  |
| `run-tempo`              | `muted`       | run step | 4.5:1  | 6.6:1  |
| `run-fast`               | `muted`       | run step | 4.3:1  | 4.7:1  |
| `run-other`              | `muted`       | run step | 5.1:1  | 5.2:1  |

The Food rings draw calories in `kcal` up to the target and `kcal-over` once over it, and protein in `protein`, then `protein-reached` once reached. Each lap fades from a pale start, 73% of the way from its colour to `ring-fade` (the page colour), to full colour at its round end, along the curve `fraction ** 2.73`. Where laps overlap, their colours multiply in light mode and screen in dark mode. A ring draws four laps at most. `ringLaps` in `@bent/fitness-contracts` works out every arc's colour, so both apps draw the same colours. The rings and the legend's marks use the ring's colour, which meets 3:1 for graphics. Use the corresponding text tokens for amounts and labels.

Use `missed` for status icons and `missed-soft-foreground` on `missed-soft` for text. In light mode, draw the cyan meter on its graphite track and use `chart-2` on a dark surface.

The iPhone uses platform-specific greys for placeholder text, chevrons and separators. In dark mode these are `#5f707a`, `#4b5a64` and `#2e3d46`, respectively.

## Dark mode

The website follows the device's light or dark setting. Settings → Appearance → Theme offers System, Light and Dark. The choice is saved in the `fitness-theme` cookie for a year, and the server reads it to render `<html class="dark">` or `<html class="light">`, so the first paint already has the right colours. Without the cookie the page uses `prefers-color-scheme`. The browser bar colour comes from two `theme-color` meta tags, one for each scheme.

Write dark styles with the `dark:` variant, which covers both the class and the system setting. Prefer tokens, which change on their own, over `dark:` overrides.

The iPhone app offers the same choice under Settings → Appearance → Theme, with the same wording from `@bent/fitness-contracts/appearance`. The iPhone keeps the choice for every account and applies it before the first screen renders, so native headers, tab bars, sheets, controls, and the status bar match the screens. The launch image iOS shows before the app starts, widgets, the Live Activity and the Apple Watch app follow the device's setting.

## Type

On the web, set page and section headings in Space Grotesk, body copy in Inter and fixed-width figures in Geist Mono. Use the system type scale on Apple devices. `h1`, `h2` and `h3` take the first three sizes by default.

| Role          | Tailwind class       | Size                           | Weight | iPhone role  |
| ------------- | -------------------- | ------------------------------ | ------ | ------------ |
| Page title    | `text-page-title`    | 28 to 36px, by screen width    | 700    | `largeTitle` |
| Hero          | `text-hero`          | 26 to 32px, by screen width    | 700    | `title`      |
| Section title | `text-section-title` | 20px                           | 700    | `title`      |
| Card title    | `text-card-title`    | 17px                           | 650    | `headline`   |
| Body          | `text-body`          | 16px, line height 1.5          | 400    | `body`       |
| Meta          | `text-meta`          | 13px                           | 500    | `label`      |
| Eyebrow       | `text-eyebrow`       | 12px, uppercase, wide tracking | 700    | `caption`    |

Meta text uses `text-muted-foreground`. Numbers that change in place use `tabular-nums`. The hero size names the session an ink hero card leads with, such as today's workout.

## Spacing and layout

Spacing uses Tailwind's 4px scale. Keep to these steps:

- 8px (`gap-2`) between a label and its control, or items in a row.
- 12px (`gap-3`) between related cards and fields.
- 16px or 20px (`p-4 sm:p-5`) inside a card.
- 32px (`mt-8`) between page sections.

The page gutter is `px-gutter`: 16px on phones, 24px from 640px and 32px from 1024px. Page content sits in a container `max-w-page` (68rem) wide. Long text keeps to `max-w-prose`, about 65 characters.

The header in `src/components/account-frame.tsx` holds the wordmark, save status, Settings and account menu. Keep Bounce beside the title or in the panel that reacts to the current activity. On phones the four main sections sit in the bottom tab bar. At 1024px they move into the header. Cyan marks the active section. Use `--header` and `--tabbar` to keep content clear of fixed controls.

## Screen layout

Every signed-in screen follows the same frame, so skeletons and loaded screens line up:

1. `Page` from `src/components/ui/page.tsx` is the screen's root. It's a grid with 32px (`gap-8`) between sections.
2. `PageHeader` holds `PageTitle`: Bounce at 68px, an optional eyebrow, the `h1` and a description, with actions beside it from 640px. A screen below another, such as a workout plan, puts a back link (`backLinkClass`) above its header.
3. Sections follow, each a `Section` with a `SectionHeader` (`SectionTitle`, an optional description and an action at the end) and its content 12px below.
4. From 1024px, screens with a summary use two columns: content on the left and a 20rem summary column on the right (`lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-x-8`). The header and full-width pieces span both with `lg:col-span-full`. Week puts its totals there.

The lead item on a screen, such as the selected day's card on Week or the workout in progress, is an ink hero card (`Card tone="ink"`) with a cyan eyebrow, the name in `text-hero`, facts as quiet chips and one cyan primary button. The selected day on the week board is cyan with ink text, and today's date sits in an `emphasis` circle. A screen below another, such as a workout or run plan, names its kind and date in an `emphasis` eyebrow above the title, for example "Workout plan · Fri 4 Dec 2026". A list's section title is an eyebrow (`text-eyebrow`, uppercase). Cards and grouped lists keep a hairline border in light and dark. Other cards use the default tone. Rows of like items, such as a routine's exercises, sit in one `ItemGroup` card with a line between rows rather than a card each. Figures use `StatLabel`, `StatValue` and `StatFigure` in a `<dl>`.

A skeleton for a screen uses the same frame: a `PageHeader` placeholder, then one `Skeleton` per section with that section's height, in the same columns.

## Components

Every component follows the same rules:

- **Components live in the project, in shadcn style.** Website components are source files in `src/components/ui`. Shared UI SDK controls for every bent.build app are in `packages/ui/src/sdk`, imported as `@bent/ui/sdk/*`.
- **Build from UI SDK parts.** When UI SDK has a part, such as a button, field, select, segmented control, checkbox, radio, separator, dialog or meter, the component wraps it, so browser agents can find and use it. `bun run lint` refuses raw controls and Base UI or Radix imports. UI SDK parts carry `data-*` state attributes, so style states with variants such as `data-checked:` and `data-open:`.
- **Style with Tailwind classes only.** Give variants with `cva`, merge classes with `cn()` from `@bent/ui/utils` (clsx and tailwind-merge), accept a `className` prop for overrides and put a `data-slot` attribute on each part. A component whose root is a UI SDK part takes that part's own slot. Tests and code find the app's own elements by role, label or `data-slot`, not by class name.
- **Read tokens from the theme.** Colours, radii, shadows, spacing and type sizes are CSS variables that `src/styles.css` maps into Tailwind's theme. `src/styles.css` is the only stylesheet: the Tailwind import, the tokens and the base layer.
- **Lint enforces these rules.** `bun run lint` rejects:
  - a `style` prop, written directly, spread into props or passed to `createElement`, unless it sets a value only known at runtime, such as a bar's measured height, and sits behind an `eslint-disable-next-line fitness/no-inline-style` comment that says why
  - stylesheet imports, static or dynamic, other than the root route's `styles.css`, and any stylesheet file besides `src/styles.css`
  - classes Tailwind doesn't know, conflicting or duplicate classes, and classes out of Tailwind's order (`bun run lint --fix` sorts them)
  - arbitrary colour values such as `bg-[#fff]` or `bg-[red]`; use a theme token

  `tests/ui-slots.test.ts` checks that every component in `src/components/ui` sets a `data-slot` on its root element.

The parts available now:

- **Button appearances.** `Button` takes `appearance` (`primary`, `outline`, `ghost`, `ink`) and `size` (`default`, `sm`, `icon`). Use `buttonVariants()` on other UI SDK parts that look like buttons, such as a dialog's close part or a link. Keep one cyan primary button in view at a time, for the screen's main action.
- **Field looks.** `controlClass`, `selectTriggerClass`, `selectContentClass` and `selectItemClass` from `@bent/ui/sdk/field` style menu triggers and popups to match the fields.
- **Presentation.** `src/components/ui` holds `Card` (with `tone="ink"` for hero panels and `tone="accent"` for tinted ones, and `as` for its element), `Badge`, `Alert`, `Skeleton`, `Separator` (which wraps UI SDK's separator), `Page` and its header parts, `Section`, `ItemGroup` and `Item`, `Empty`, the `Stat` parts, `ProgressBar` and the `Sheet` parts, which style a UI SDK dialog as a sheet from the bottom on phones and centred from 640px.
- **Ink surfaces.** Inside an ink card, `onInk` from `src/components/ui/tone.ts` turns outline buttons, meta text and chips light. `textLinkVariants` links turn cyan there.
- **Bars.** `ProgressBar` is a decorative bar for a fraction the text beside it already states: cyan on the ink `meter-track`, with a lighter track inside an ink card. Use `Meter` when the bar is the only place a value shows.
- **Icons** are the line icons in `src/components/icons.tsx`.

## Loading

Show the layout before the data arrives. A `Skeleton` takes the size and position of the content it stands for, so nothing shifts when that content appears. Skeletons are hidden from screen readers. Name what is loading in a status message or the page heading. Show cached data straight away and refresh it in place rather than showing a skeleton again. Keep text such as "Loading…" for places too small for a skeleton, such as the save status.
