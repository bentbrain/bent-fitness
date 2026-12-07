import type { ComponentProps } from "react";
import {
  MenuContent as SdkMenuContent,
  MenuGroupLabel as SdkMenuGroupLabel,
  MenuItem as SdkMenuItem,
  MenuSeparator as SdkMenuSeparator,
  MenuSubContent as SdkMenuSubContent,
  MenuSubTrigger as SdkMenuSubTrigger,
} from "@ui-sdk/react/menu";
import { cn } from "@bent/ui/utils";

/**
 * A UI SDK menu styled as a card that drops from its trigger. Put
 * `MenuItem`s, labelled groups, separators and submenus inside
 * `MenuContent`. UI SDK parts set their own `data-slot`, such as
 * `menu-content`.
 */
const surface =
  "z-50 grid max-h-(--available-height) min-w-48 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-lift outline-none motion-safe:animate-fade-in";

export function MenuContent({
  className,
  ...props
}: ComponentProps<typeof SdkMenuContent> & { className?: string }) {
  return (
    <SdkMenuContent
      sideOffset={6}
      collisionPadding={16}
      className={cn(surface, className)}
      {...props}
    />
  );
}

export function MenuSubContent({
  className,
  ...props
}: ComponentProps<typeof SdkMenuSubContent> & { className?: string }) {
  return (
    <SdkMenuSubContent
      sideOffset={4}
      collisionPadding={12}
      className={cn(surface, "min-w-44", className)}
      {...props}
    />
  );
}

const itemClass =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-[0.9375rem] font-semibold text-foreground no-underline outline-none select-none data-disabled:cursor-default data-disabled:font-medium data-disabled:text-muted-foreground data-highlighted:bg-accent data-highlighted:text-accent-foreground sm:min-h-10 [&_svg]:flex-none";

export function MenuItem({
  className,
  ...props
}: ComponentProps<typeof SdkMenuItem> & { className?: string }) {
  return <SdkMenuItem className={cn(itemClass, className)} {...props} />;
}

export function MenuSubTrigger({
  className,
  ...props
}: ComponentProps<typeof SdkMenuSubTrigger> & { className?: string }) {
  return (
    <SdkMenuSubTrigger
      className={cn(
        itemClass,
        "data-open:bg-accent data-open:text-accent-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function MenuGroupLabel({
  className,
  ...props
}: ComponentProps<typeof SdkMenuGroupLabel> & { className?: string }) {
  return (
    <SdkMenuGroupLabel
      className={cn(
        "px-3 pt-2 pb-1 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase",
        className,
      )}
      {...props}
    />
  );
}

export function MenuSeparator({
  className,
  ...props
}: ComponentProps<typeof SdkMenuSeparator> & { className?: string }) {
  return (
    <SdkMenuSeparator
      className={cn("my-1.5 h-px bg-border", className)}
      {...props}
    />
  );
}
