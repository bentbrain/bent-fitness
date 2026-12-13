import type { ReactNode } from "react";
import { cn } from "@bent/ui/utils";

const paths = {
  menu: <path d="M3 6h18M3 12h18M3 18h18" />,
  arrowRight: <path d="M4 12h16m-7-7 7 7-7 7" />,
  phone: (
    <>
      <rect x="5.5" y="2" width="13" height="20" rx="3" />
      <path d="M10.5 18.5h3" />
    </>
  ),
  week: (
    <>
      <rect x="3.5" y="5" width="17" height="15" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4M7 13h2M11 13h2M15 13h2M7 16.5h2" />
    </>
  ),
  exercises: (
    <>
      <path d="M2.5 9.5v5M5.5 7.5v9M18.5 7.5v9M21.5 9.5v5M5.5 12h13" />
    </>
  ),
  food: (
    <>
      <path d="M3.5 11h17a8.5 8.5 0 0 1-17 0Z" />
      <path d="M8 8c0-2 2-2 2-4M13 8c0-2 2-2 2-4" />
    </>
  ),
  progress: (
    <>
      <path d="M3.5 20.5h17" />
      <path d="M4 16l5-5 4 3 7-8" />
      <path d="M15 6h5v5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M18.94 10.08L21.47 10.45L21.47 13.55L18.94 13.92L18.26 15.55L19.79 17.6L17.6 19.79L15.55 18.26L13.92 18.94L13.55 21.47L10.45 21.47L10.08 18.94L8.45 18.26L6.4 19.79L4.21 17.6L5.74 15.55L5.06 13.92L2.53 13.55L2.53 10.45L5.06 10.08L5.74 8.45L4.21 6.4L6.4 4.21L8.45 5.74L10.08 5.06L10.45 2.53L13.55 2.53L13.92 5.06L15.55 5.74L17.6 4.21L19.79 6.4L18.26 8.45Z" />
    </>
  ),
  back: <path d="M15 5l-7 7 7 7" />,
  forward: <path d="M9 5l7 7-7 7" />,
  down: <path d="M6 9l6 6 6-6" />,
  return: <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  undo: <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  redo: <path d="m15 14 5-5-5-5m5 5H9.5a5.5 5.5 0 0 0 0 11H13" />,
  check: <path d="M4.5 12.5l5 5 10-11" />,
  play: <path d="M7 4.5v15l12-7.5Z" />,
  plus: <path d="M12 4v16M4 12h16" />,
  trash: (
    <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5" />
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
      <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  minus: <path d="M7 12h10" />,
  repeat: (
    <path d="M17 2.5l3 3-3 3M4 11.5V10a4.5 4.5 0 0 1 4.5-4.5H20M7 21.5l-3-3 3-3M20 12.5V14a4.5 4.5 0 0 1-4.5 4.5H4" />
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />
    </>
  ),
  grip: <path d="M5 8h14M5 12h14M5 16h14" />,
  flag: <path d="M5 21V4M5 4h12l-2.5 4.5L17 13H5" />,
  run: (
    <>
      <circle cx="15" cy="4.5" r="2" />
      <path d="M5 21l4-6 3 2 1-5 4 3h3M9 11l3-3 4 1" />
    </>
  ),
  timer: (
    <>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 13.5V10M10 3h4M18.5 6.5l-1.5 1.5" />
    </>
  ),
  download: <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15" />,
  share: (
    <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M5.5 11.5v7a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-7" />
  ),
  signOut: (
    <path d="M14 4.5H6.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1H14M10 12h10M16.5 8.5 20 12l-3.5 3.5" />
  ),
  layers: (
    <>
      <path d="M12 3.5l9 4.5-9 4.5-9-4.5Z" />
      <path d="M3 12.5l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <path d="M8.5 18h7a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7h7" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5l5 5" />
    </>
  ),
  skip: <path d="M6 5l9 7-9 7ZM18 5v14" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  pencil: (
    <path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5 4 20ZM13.5 7l3 3" />
  ),
  history: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" />
      <path d="M3.5 4v4h4M12 7.5V12l3 2" />
    </>
  ),
  external: <path d="M13.5 4.5h6v6M19.5 4.5l-8 8M17 14v5.5H4.5V7H10" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17v.5" />
    </>
  ),
  mail: (
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="m4 7 8 6 8-6" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

/** A decorative line icon. Pair it with visible text or an accessible name. */
export function Icon({
  name,
  size = 20,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      data-slot="icon"
      className={cn("flex-none", className)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
