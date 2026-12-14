import { Dialog, DialogClose, DialogTrigger } from "@ui-sdk/react/dialog";
import { appFeatures, type AppFeature } from "@bent/fitness-contracts/landing";
import { cn } from "@bent/ui/utils";
import { Icon, type IconName } from "../icons";
import {
  SheetBackdrop,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  sheetCloseClass,
} from "../ui/sheet";
import { LiveActivity, liveActivityArtwork } from "./iphone-section";
import { SectionHeading } from "./sections";
import { stories, type StoryKey } from "./stories";
import { StoryScene } from "./story-scenes";

const features: Record<AppFeature, { icon: IconName; story?: StoryKey }> = {
  week: { icon: "week", story: "run" },
  workouts: { icon: "exercises" },
  food: { icon: "food", story: "food" },
  progress: { icon: "progress", story: "pace" },
};

function FeaturePreview({ id }: { id: AppFeature }) {
  const story = stories.find(({ key }) => key === features[id].story);
  if (id !== "workouts") {
    if (!story) return null;
    return (
      <div role="img" aria-label={story.scene}>
        <StoryScene story={story.key} after />
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      <strong>Live Activity on iPhone</strong>
      <div
        role="img"
        aria-label={liveActivityArtwork.label}
        className={cn(
          "grid justify-items-center gap-3 rounded-2xl px-3 py-10",
          liveActivityArtwork.wallpaper,
        )}
      >
        <LiveActivity />
      </div>
    </div>
  );
}

/** The app's four parts, each opening a preview of its screen. */
export function FeatureGrid() {
  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="mx-auto grid max-w-landing gap-10 px-gutter py-16 md:py-24"
    >
      <SectionHeading
        id="features-heading"
        eyebrow="Web and iPhone"
        tone="ink"
        lede="The same plan, logbook and progress on the website and iPhone. Choose a part to preview its screen."
      >
        Plan the week. Log every set and meal.
      </SectionHeading>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {appFeatures.map(({ id, name, text }, index) => (
          <li key={id}>
            <Dialog>
              <DialogTrigger
                aria-label={`Preview ${name}`}
                aria-describedby={`feature-${id}`}
                className="group relative grid size-full content-start gap-3 overflow-hidden rounded-[20px] border border-ink-foreground/12 bg-ink-foreground/[0.04] p-6 text-left transition-[border-color,background-color] hover:border-volt/60 hover:bg-ink-foreground/[0.07] max-sm:grid-cols-[auto_1fr_auto] max-sm:items-center max-sm:p-5"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-[3px] origin-left scale-x-0 bg-volt transition-transform duration-300 group-hover:scale-x-100 group-focus-visible:scale-x-100"
                />
                <span className="flex items-center justify-between max-sm:contents">
                  <span className="flex items-center gap-3 text-volt">
                    <Icon name={features[id].icon} size={28} />
                    <span
                      aria-hidden="true"
                      className="font-mono text-[0.75rem] font-semibold tracking-[0.16em] text-ink-muted max-sm:hidden"
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                  </span>
                  <span className="grid size-8 place-items-center rounded-full border border-ink-foreground/15 text-ink-foreground/65 transition-colors group-hover:border-volt group-hover:bg-volt group-hover:text-volt-foreground max-sm:col-start-3 max-sm:row-start-1">
                    <Icon name="plus" size={17} />
                  </span>
                </span>
                <strong className="font-display text-[1.75rem] leading-none font-bold tracking-[-0.03em] max-sm:col-start-2 max-sm:row-start-1 max-sm:text-2xl sm:mt-6">
                  {name}
                </strong>
                <span
                  id={`feature-${id}`}
                  className="text-[0.9375rem] leading-relaxed text-ink-foreground/70 max-sm:col-span-full"
                >
                  {text}
                </span>
              </DialogTrigger>
              <SheetBackdrop />
              <SheetContent className="max-w-md">
                <SheetHeader>
                  <SheetTitle>{name}</SheetTitle>
                  <DialogClose
                    className={sheetCloseClass}
                    aria-label="Close preview"
                  >
                    <Icon name="close" />
                  </DialogClose>
                </SheetHeader>
                <SheetBody>
                  <SheetDescription>{text}</SheetDescription>
                  <FeaturePreview id={id} />
                </SheetBody>
              </SheetContent>
            </Dialog>
          </li>
        ))}
      </ul>
    </section>
  );
}
