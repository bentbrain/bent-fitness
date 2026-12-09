import { formatShortDate } from "@bent/fitness-contracts/domain";

/**
 * Bodyweight's card: the average of the latest weigh-ins and the chart of
 * every weigh-in. Bodyweight and the landing page's Weigh-in story both draw
 * them from here.
 */

/** One weigh-in a day, oldest first. */
type WeighIn = { date: string; kg: number };

/** The chart's date, high and low labels, sized by `labelSize`. */
const chartText = "fill-muted-foreground font-sans font-semibold";

/** The average of the latest 7 weigh-ins, or null before the first. */
export function latestAverage(daily: readonly WeighIn[]) {
  const recent = daily.slice(-7);
  return recent.length
    ? recent.reduce((sum, weighIn) => sum + weighIn.kg, 0) / recent.length
    : null;
}

/**
 * Where the chart draws each weigh-in in its 600 by 250 box, with room for
 * the High and Low labels, and the average of up to 7 weigh-ins ending on
 * each date.
 */
export function weightChart(points: readonly WeighIn[]) {
  const lowest = Math.min(...points.map((w) => w.kg)),
    highest = Math.max(...points.map((w) => w.kg));
  const min = lowest - 0.5,
    max = highest + 0.5;
  const first = points[0],
    last = points.at(-1);
  const x = (date: string) =>
    first && last && last.date !== first.date
      ? 30 +
        ((Date.parse(date) - Date.parse(first.date)) /
          (Date.parse(last.date) - Date.parse(first.date))) *
          540
      : 300;
  const y = (kg: number) => 175 - ((kg - min) / (max - min)) * 125;
  const trend = points.map((point, index) => {
    const window = points.slice(Math.max(0, index - 6), index + 1);
    return {
      date: point.date,
      kg: window.reduce((sum, item) => sum + item.kg, 0) / window.length,
    };
  });
  return { lowest, highest, first, last, x, y, trend };
}

/** The card's heading and its large average, or a dash before any weigh-in. */
export function WeightAverage({
  value,
  units,
}: {
  /** The average as shown, such as "78.8". */
  value: string | null;
  units: string;
}) {
  return (
    <>
      <p className="mt-0 mb-1 text-[0.8125rem] font-semibold text-muted-foreground">
        Latest 7 weigh-ins · average
      </p>
      <strong
        data-slot="big-number"
        className="text-[2.25rem] leading-[1.1] font-[750] tracking-[-0.03em] text-foreground tabular-nums"
      >
        {value ?? "—"}{" "}
        <small className="text-[1rem] font-semibold text-muted-foreground">
          {units}
        </small>
      </strong>
    </>
  );
}

/**
 * The chart's lines inside its SVG: dotted High and Low lines, a solid line
 * through each weigh-in, a dashed line for the average, and the first and
 * last dates.
 */
export function WeightChartMarks({
  points,
  chart,
  shown,
  labelSize = 13,
}: {
  points: readonly WeighIn[];
  chart: ReturnType<typeof weightChart>;
  /** A weight as the chart labels it, such as "78.4 kg". */
  shown: (kg: number) => string;
  /**
   * The labels' font size in the chart's 600 by 250 box. A chart drawn
   * narrower than Bodyweight's can raise it so its labels stay readable.
   */
  labelSize?: number;
}) {
  const { lowest, highest, first, last, x, y, trend } = chart;
  return (
    <>
      {[
        { kg: highest, name: "High" },
        { kg: lowest, name: "Low" },
      ]
        .slice(0, lowest === highest ? 1 : 2)
        .map((line) => (
          <g key={line.name}>
            <line
              x1="30"
              x2="570"
              y1={y(line.kg)}
              y2={y(line.kg)}
              stroke="currentColor"
              opacity=".25"
              strokeDasharray="2 6"
            />
            <text
              className={chartText}
              fontSize={labelSize}
              x="570"
              // High's baseline sits 10 units above its line. Low hangs
              // below its line, 15 units clear of it plus the label's size.
              y={
                line.name === "High"
                  ? y(line.kg) - 10
                  : y(line.kg) + 15 + labelSize
              }
              textAnchor="end"
            >
              {line.name} {shown(line.kg)}
            </text>
          </g>
        ))}
      <polyline
        points={points.map((w) => `${x(w.date)},${y(w.kg)}`).join(" ")}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth="3"
      />
      {points.map((w) => (
        <circle
          key={w.date}
          cx={x(w.date)}
          cy={y(w.kg)}
          r="4"
          fill="var(--chart-1)"
        />
      ))}
      <polyline
        points={trend
          .map((point) => `${x(point.date)},${y(point.kg)}`)
          .join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeDasharray="8 5"
      />
      <text className={chartText} fontSize={labelSize} x="30" y="240">
        {first ? formatShortDate(first.date) : ""}
      </text>
      <text
        className={chartText}
        fontSize={labelSize}
        x="570"
        y="240"
        textAnchor="end"
      >
        {last && last.date !== first?.date ? formatShortDate(last.date) : ""}
      </text>
    </>
  );
}
