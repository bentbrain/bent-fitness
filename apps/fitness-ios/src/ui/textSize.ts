import { useWindowDimensions } from "react-native";

/** The text scale where iOS's accessibility sizes begin. */
const accessibilityScale = 1.6;

/**
 * Whether the text is at one of iOS's accessibility sizes. Rows that sit
 * side by side at standard sizes stack at these, so words keep whole lines.
 */
export function useLargeText() {
  return useWindowDimensions().fontScale >= accessibilityScale;
}
