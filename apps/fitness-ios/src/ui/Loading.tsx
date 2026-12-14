import { View } from "react-native";
import { Ket } from "./Ket";
import { Skeleton, SkeletonGroup } from "./Skeleton";
import { Wordmark } from "./Wordmark";

/**
 * The first screen while the app reads the saved sign-in: the wordmark on
 * the page, where the launch screen shows it, with Bounce above, until the
 * app knows which screen to open.
 */
export function LaunchScreen({ label }: { label: string }) {
  return (
    <View
      className="flex-1 items-center justify-center bg-screen"
      accessible
      accessibilityLabel={label}
      testID="screen-loading"
    >
      <View className="items-center">
        <View className="absolute bottom-full mb-5">
          <Ket size={68} />
        </View>
        <Wordmark size="xl" />
      </View>
    </View>
  );
}

/**
 * The Week screen's layout while an account opens for the first time on
 * this iPhone: the title, the date bar, the week board, the session
 * buttons and today's card, in the places the content takes when it arrives.
 */
export function WeekSkeleton({ label }: { label: string }) {
  return (
    <SkeletonGroup label={label} className="flex-1 bg-screen" testID="screen-loading">
      <View className="gap-8 px-4 pt-safe-offset-17">
        <View className="flex-row items-center gap-2.5">
          <Ket size={48} />
          <Skeleton className="h-9 w-24" />
          <Skeleton className="ml-auto h-5 w-32" />
        </View>
        <View className="gap-3">
          <Skeleton className="h-18 rounded-card" />
          <View className="flex-row justify-around">
            {Array.from({ length: 3 }, (_, index) => (
              <View key={index} className="items-center gap-1.5">
                <Skeleton className="size-13 rounded-full" />
                <Skeleton className="h-4 w-12" />
              </View>
            ))}
          </View>
          <View className="flex-row gap-1 rounded-card border border-border bg-card p-1 border-continuous">
            {Array.from({ length: 7 }, (_, index) => (
              <Skeleton key={index} className="h-20 flex-1 rounded-control" />
            ))}
          </View>
          <Skeleton className="mt-2 h-4 w-24" />
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-12 rounded-full" />
          <Skeleton className="h-12 rounded-full" />
        </View>
      </View>
    </SkeletonGroup>
  );
}
