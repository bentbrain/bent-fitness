import { useEffect, useRef, useState } from "react";
import { photoOwnerParam } from "@bent/fitness-contracts";
import { fetchForAccount } from "../account-guard";
import { releaseForAccount } from "../account-release";
import { cn } from "@bent/ui/utils";

/**
 * One of `owner`'s photos. It loads through the account guard once it
 * nears the screen, so a reply for another account locks the page instead
 * of showing, and shows once the server confirms the account again.
 */
export function AccountPhoto({
  owner,
  id,
  name,
  className,
}: {
  owner: string;
  id: string;
  name: string;
  className?: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: "200px" },
    );
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    const stop = new AbortController();
    let shown: string | null = null;
    void fetchForAccount(
      owner,
      `/api/photos/${id}?${new URLSearchParams({ [photoOwnerParam]: owner })}`,
      { cache: "no-store", signal: stop.signal },
      async (reply) => (reply.ok ? reply.blob() : null),
    )
      .then(async (blob) => {
        if (!blob || stop.signal.aborted) return;
        // A photo shows only once the server confirms its account is still
        // signed in: see account-release.
        await releaseForAccount(owner, () => {
          if (stop.signal.aborted) return;
          shown = URL.createObjectURL(blob);
          setUrl(shown);
        });
      })
      .catch(() => undefined);
    return () => {
      stop.abort();
      if (shown) URL.revokeObjectURL(shown);
    };
  }, [near, owner, id]);
  return (
    <div
      ref={frame}
      data-slot="account-photo"
      className={cn(
        "aspect-square w-full overflow-hidden rounded-md border border-border bg-muted",
        className,
      )}
    >
      {url && <img className="size-full object-cover" src={url} alt={name} />}
    </div>
  );
}
