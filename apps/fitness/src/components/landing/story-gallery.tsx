import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Button } from "@bent/ui/sdk/button";
import { cn } from "@bent/ui/utils";
import { Icon } from "../icons";
import { useMotionAllowed } from "../ui/motion";
import { AssistantTag } from "./assistant-stickers";
import { StoryScene } from "./story-scenes";
import { assistants, sceneLabel, stories } from "./stories";
import type { Assistant, Story } from "./stories";

/** How long each story stays on screen while the gallery plays. */
const storyMs = 8000; // Matches --animate-story-turn in styles.css.

/**
 * How far a story has got: -1 before it starts, 0 once the message is
 * sent, 1 when byo.fitness has changed and 2 when the assistant has replied.
 */
type Phase = -1 | 0 | 1 | 2;

const timeline: [Phase, number][] = [
  [0, 100],
  [1, 1100],
  [2, 2600],
];

function speaker(order: readonly Assistant[], index: number) {
  return order[index % order.length] ?? assistants[0];
}

/**
 * The example conversations. Wider screens get a stage with a tab for each
 * story that plays through them in turn; phones get a row of cards to
 * swipe. The assistants answer in the shuffled order the introduction shows.
 */
export function StoryGallery({
  order,
}: {
  order: readonly Assistant[] | null;
}) {
  const names = order ?? assistants;
  return (
    <div data-slot="story-gallery">
      <StoryStage order={names} />
      <StoryDeck order={names} />
    </div>
  );
}

function StatusLine({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-2 rounded-full border border-ink-foreground/15 bg-ink-foreground/8 px-3 py-1 font-mono text-[0.75rem] text-ink-muted",
        className,
      )}
    >
      <span className="size-[7px] rounded-full bg-done" />
      {children}
    </span>
  );
}

function UserBubble({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 ml-auto max-w-[88%] rounded-2xl rounded-br-[5px] bg-ink-foreground px-3.5 py-2.5 text-[0.875rem] leading-snug text-ink">
      {children}
    </p>
  );
}

/** One story's chat, with the parts that haven't happened yet held back. */
function Chat({
  story,
  name,
  phase,
}: {
  story: Story;
  name: Assistant;
  phase: Phase;
}) {
  const step = (at: Phase) =>
    cn(
      "transition-[opacity,translate] duration-400",
      phase >= at ? "opacity-100" : "translate-y-1.5 opacity-0",
    );
  return (
    <>
      <div className={cn("grid gap-1", step(0))}>
        <span className="text-right text-[0.75rem] text-ink-muted">You</span>
        <UserBubble>{story.prompt}</UserBubble>
      </div>
      <div className={step(1)}>
        <StatusLine>{story.status}</StatusLine>
      </div>
      <div className={cn("grid justify-items-start gap-1.5", step(2))}>
        <span className="text-[0.75rem] text-ink-muted">{name}</span>
        <p className="m-0 max-w-[88%] rounded-2xl rounded-bl-[5px] border border-ink-foreground/15 bg-ink-foreground/8 px-3.5 py-2.5 text-[0.875rem] leading-snug">
          {story.reply}
        </p>
      </div>
    </>
  );
}

/**
 * The stage for wider screens. Every story's finished chat and screen sit
 * invisibly in the same grid cell as the live one, so the stage is always
 * as tall as its tallest story and nothing below it moves between stories.
 */
function StoryStage({ order }: { order: readonly Assistant[] }) {
  const motion = useMotionAllowed();
  const [current, setCurrent] = useState(0);
  const [phase, setPhase] = useState<Phase>(2);
  const [playing, setPlaying] = useState(false);
  // Counts tab choices, so choosing the story already showing replays it.
  const [round, setRound] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const tablist = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const revealTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Whether the gallery has had its one chance to start on its own. Using
  // the tabs or the story uses it up, so after that only Play starts the
  // rotation.
  const decided = useRef(false);
  // Whether stories reveal in turn. Until the gallery plays or a tab is
  // chosen, the story the server drew stays whole.
  const reveal = useRef(false);
  const storyFocused = () =>
    [tablist.current, panel.current].some(
      (part) => part?.contains(document.activeElement) ?? false,
    );

  // Focus on the tabs or the story before the page's scripts ran counts as
  // using them.
  useEffect(() => {
    if (storyFocused()) decided.current = true;
  }, []);

  // The gallery starts playing the first time the browser says motion is
  // welcome, unless the visitor is already on the stories. It stops whenever
  // motion is turned off.
  useEffect(() => {
    if (!motion) {
      reveal.current = false;
      setPlaying(false);
      return;
    }
    if (decided.current) return;
    decided.current = true;
    if (storyFocused()) return;
    reveal.current = true;
    setPlaying(true);
  }, [motion]);

  // Reveal the story's message, change and reply in turn.
  useEffect(() => {
    if (!motion || !reveal.current) {
      setPhase(2);
      return;
    }
    setPhase(-1);
    const timers = timeline.map(([next, ms]) =>
      setTimeout(() => setPhase(next), ms),
    );
    revealTimers.current = timers;
    return () => timers.forEach(clearTimeout);
  }, [current, motion, round]);

  // While playing, move to the next story after each full turn.
  useEffect(() => {
    if (!motion || !playing) return;
    const timer = setTimeout(
      () => setCurrent((index) => (index + 1) % stories.length),
      storyMs,
    );
    return () => clearTimeout(timer);
  }, [current, playing, motion, round]);

  // Pausing, or using the tabs or the story, stops the rotation, shows the
  // whole story at once and rules out starting again on its own. The next
  // reveal waits for Play or a tab choice.
  const hold = () => {
    decided.current = true;
    reveal.current = false;
    setPlaying(false);
    revealTimers.current.forEach(clearTimeout);
    setPhase(2);
  };

  const choose = (index: number) => {
    hold();
    reveal.current = true;
    setCurrent(index);
    setRound((count) => count + 1);
  };

  // Arrow keys move from the focused tab, which can differ from the story
  // showing if the gallery moved on before the tab took focus.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const focused = tabs.current.findIndex(
      (tab) => tab === document.activeElement,
    );
    const from = focused === -1 ? current : focused;
    const next = (from + step + stories.length) % stories.length;
    choose(next);
    tabs.current[next]?.focus();
  };

  const story = stories[current] ?? stories[0];
  return (
    <div className="hidden gap-4 md:grid">
      <div className="flex items-center justify-between gap-3">
        <div
          ref={tablist}
          role="tablist"
          aria-label="Example conversations"
          className="flex flex-wrap gap-1.5"
          onKeyDown={onKeyDown}
          // Focus on the tabs stops the rotation; Play starts it again.
          onFocus={hold}
        >
          {stories.map((item, index) => {
            const selected = index === current;
            return (
              <Button
                key={item.key}
                ref={(node) => {
                  tabs.current[index] = node;
                }}
                role="tab"
                id={`story-tab-${item.key}`}
                aria-selected={selected}
                aria-controls="story-panel"
                tabIndex={selected ? 0 : -1}
                onClick={() => choose(index)}
                className={cn(
                  "relative h-8 overflow-hidden rounded-full border px-3.5 text-[0.8125rem] font-semibold transition-colors",
                  selected
                    ? "border-volt bg-volt text-volt-foreground"
                    : "border-ink-foreground/15 bg-ink-foreground/8 text-ink-muted hover:text-ink-foreground",
                )}
              >
                {item.label}
                {selected && playing && (
                  // A new bar for each turn, so its fill starts from empty.
                  <span
                    key={round}
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[3px] origin-left animate-story-turn bg-ink/35"
                  />
                )}
              </Button>
            );
          })}
        </div>
        {motion && (
          <Button
            onClick={() => {
              if (playing) {
                hold();
                return;
              }
              reveal.current = true;
              setPlaying(true);
            }}
            aria-label={playing ? "Pause stories" : "Play stories"}
            className="grid size-8 place-items-center rounded-full border border-ink-foreground/15 bg-ink-foreground/8 text-ink-muted hover:text-ink-foreground"
          >
            {playing ? (
              <svg
                viewBox="0 0 16 16"
                aria-hidden="true"
                className="size-3.5 fill-current"
              >
                <rect x="3.5" y="2.5" width="3" height="11" rx="1" />
                <rect x="9.5" y="2.5" width="3" height="11" rx="1" />
              </svg>
            ) : (
              <Icon name="play" size={14} />
            )}
          </Button>
        )}
      </div>
      <div
        ref={panel}
        role="tabpanel"
        id="story-panel"
        tabIndex={0}
        onFocus={hold}
        aria-labelledby={`story-tab-${story.key}`}
        className="grid grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] gap-5"
      >
        <div className="grid grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-[22px] border border-ink-foreground/12 bg-ink-foreground/4">
          <div className="flex items-center gap-2 border-b border-ink-foreground/10 px-4 py-3">
            <AssistantTag name={speaker(order, current)} />
            <span className="ml-auto inline-flex items-center gap-1.5 text-[0.75rem] text-ink-muted">
              <span className="size-[7px] rounded-full bg-done" />
              byo.fitness connected
            </span>
          </div>
          <div className="grid px-4 pt-6 pb-4">
            {stories.map((item, index) => (
              <div
                key={item.key}
                aria-hidden="true"
                className="invisible grid content-center gap-3 [grid-area:1/1]"
              >
                <Chat story={item} name={speaker(order, index)} phase={2} />
              </div>
            ))}
            <div className="grid content-center gap-3 [grid-area:1/1]">
              <Chat
                story={story}
                name={speaker(order, current)}
                phase={phase}
              />
            </div>
          </div>
          <div aria-hidden="true" className="px-4 pb-4">
            <div className="flex items-center gap-2 rounded-full border border-ink-foreground/15 py-1.5 pr-1.5 pl-4 text-[0.875rem] text-ink-muted">
              Message {speaker(order, current)}
              <span className="ml-auto grid size-7 place-items-center rounded-full bg-ink-foreground/15 text-ink-foreground">
                <svg
                  viewBox="0 0 16 16"
                  className="size-3.5 fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]"
                >
                  <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />
                </svg>
              </span>
            </div>
          </div>
        </div>
        <div className="grid">
          {stories.map((item) => (
            <div
              key={item.key}
              aria-hidden="true"
              className="invisible grid [grid-area:1/1]"
            >
              <StoryScene story={item.key} after />
            </div>
          ))}
          <div
            role="img"
            aria-label={sceneLabel(story, phase >= 1)}
            className="grid [grid-area:1/1]"
          >
            <StoryScene key={story.key} story={story.key} after={phase >= 1} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Swipeable story cards for phones, each with its own replay. */
function StoryDeck({ order }: { order: readonly Assistant[] }) {
  const deck = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0);

  const onScroll = () => {
    const node = deck.current;
    const first = node?.firstElementChild;
    if (!node || !(first instanceof HTMLElement)) return;
    setShown(Math.round(node.scrollLeft / (first.offsetWidth + 12)));
  };

  return (
    <div className="grid gap-3 md:hidden">
      <div
        ref={deck}
        onScroll={onScroll}
        className="-mx-gutter grid snap-x snap-mandatory scroll-px-gutter [scrollbar-width:none] auto-cols-[86%] grid-flow-col items-start gap-3 overflow-x-auto px-gutter pb-1"
      >
        {stories.map((story, index) => (
          <StoryCard
            key={story.key}
            story={story}
            name={speaker(order, index)}
          />
        ))}
      </div>
      <div aria-hidden="true" className="flex justify-center gap-1.5">
        {stories.map((story, index) => (
          <span
            key={story.key}
            className={cn(
              "h-1.5 rounded-full transition-[width,background-color] duration-300",
              index === shown
                ? "w-[18px] bg-volt"
                : "w-1.5 bg-ink-foreground/20",
            )}
          />
        ))}
      </div>
    </div>
  );
}

function StoryCard({ story, name }: { story: Story; name: Assistant }) {
  const motion = useMotionAllowed();
  const [after, setAfter] = useState(true);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (!run) return;
    const timer = setTimeout(() => setAfter(true), motion ? 700 : 0);
    return () => clearTimeout(timer);
  }, [run, motion]);

  return (
    <article
      aria-label={story.label}
      className="grid snap-start overflow-hidden rounded-[20px] border border-ink-foreground/15 bg-ink-foreground/6"
    >
      <div className="grid gap-2.5 p-3.5">
        <span className="text-eyebrow text-volt uppercase">{story.label}</span>
        <UserBubble>{story.prompt}</UserBubble>
        <AssistantTag name={name} className="mt-0.5" />
        <p className="m-0 border-l-2 border-volt pl-2.5 text-[0.8125rem] leading-normal text-ink-foreground/85">
          {story.reply}
        </p>
      </div>
      <div role="img" aria-label={sceneLabel(story, after)} className="px-2.5">
        <StoryScene key={run} story={story.key} after={after} />
      </div>
      <div className="flex items-center justify-between gap-2 p-3">
        <StatusLine className="text-[0.6875rem]">{story.status}</StatusLine>
        {!story.unchanged && (
          <Button
            onClick={() => {
              setAfter(false);
              setRun((count) => count + 1);
            }}
            aria-label={`Replay ${story.label}`}
            className="h-7 rounded-full border-[1.5px] border-ink-foreground/30 px-3 text-[0.75rem] font-semibold text-ink-foreground"
          >
            Replay
          </Button>
        )}
      </div>
    </article>
  );
}
