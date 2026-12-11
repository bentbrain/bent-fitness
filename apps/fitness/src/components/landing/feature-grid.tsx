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

export function FeatureGrid() {
  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="mx-auto grid max-w-landing gap-6 px-gutter pt-6 pb-14 md:pb-20"
    >
      <h2 id="features-heading" className="sr-only">
        Features on the web and iPhone
      </h2>
      <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {appFeatures.map(({ id, name, text }) => (
          <li key={id}>
            <Dialog>
              <DialogTrigger
                aria-label={`Preview ${name}`}
                aria-describedby={`feature-${id}`}
                className="group grid size-full content-start gap-3 rounded-2xl border border-ink-foreground/10 bg-ink-foreground/5 p-6 text-left transition-colors hover:border-ink-foreground/30 hover:bg-ink-foreground/8 max-sm:grid-cols-[auto_1fr_auto] max-sm:items-center"
              >
                <span className="flex items-center justify-between text-volt max-sm:contents">
                  <Icon name={features[id].icon} size={32} />
                  <span className="grid size-8 place-items-center rounded-full border border-ink-foreground/15 text-ink-foreground/65 group-hover:border-volt group-hover:text-volt max-sm:col-start-3 max-sm:row-start-1">
                    <Icon name="plus" size={17} />
                  </span>
                </span>
                <strong className="text-2xl tracking-tight max-sm:col-start-2 max-sm:row-start-1 sm:mt-2">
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
