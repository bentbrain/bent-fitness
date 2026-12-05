import type { Workout } from "@bent/fitness-contracts/domain";
import { View } from "react-native";
import { StatusCircle } from "../../../ui/StatusCircle";
import { sessionProgress, setTrack, trackLabel } from "./session";
import type { SetPlace } from "./session";

/**
 * Every set of the workout as a status circle, in order, under the header.
 * The circles repeat what the sets show, so VoiceOver reads the count once
 * instead: "5 of 12 sets handled".
 */
export function SetTrack({ workout, selected }: { workout: Workout; selected: SetPlace | undefined }) {
  const states = setTrack(workout, selected);
  return (
    <View
      className="flex-row flex-wrap justify-center gap-1.5 py-1"
      accessible
      accessibilityLabel={trackLabel(sessionProgress(workout))}
      testID="workout-set-count"
    >
      {states.map((state, index) => (
        <StatusCircle key={index} state={state} size={16} surface="screen" hidden />
      ))}
    </View>
  );
}
