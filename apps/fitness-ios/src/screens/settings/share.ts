import { Directory, File, Paths } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";

/** The folder in the app's caches that holds export files while they're shared. */
const exportsFolder = () => new Directory(Paths.cache, "Exports");

/** Export files that earlier builds wrote straight into the app's caches. */
const earlierExports = ["fitness-export.json", "fitness-pending.json", "fitness-typed-values.json"];

/** Why an export stopped when the sign-in it started under ended. */
const signInChanged = "The export stopped because your byo.fitness sign-in changed.";

/** Counts `clearExports` calls, so an export that started before one stops. */
let cleared = 0;

/**
 * Writes JSON text to a temporary file and opens the share sheet, so it can
 * be saved to Files or sent. The file is deleted once the sheet closes, or
 * by `clearExports` when the sign-in ends while the sheet is open, even
 * though the sheet stays on screen. When iOS ends the app while the sheet is
 * open, `clearExports` deletes it at the next launch. An export still
 * starting when `clearExports` runs, or once `signedIn` says the sign-in it
 * started under has ended, writes nothing and opens no sheet.
 */
export async function shareJson(name: string, text: string, dialogTitle: string, signedIn: () => boolean) {
  const started = cleared;
  const current = () => {
    if (cleared !== started) throw new Error("The export stopped because this iPhone's account data was removed.");
    if (!signedIn()) throw new Error(signInChanged);
  };
  current();
  if (!(await isAvailableAsync())) throw new Error("Sharing is not available on this iPhone.");
  current();
  // Each export has its own folder, so it keeps its file name and deletes only its own file.
  const folder = new Directory(exportsFolder(), crypto.randomUUID());
  const file = new File(folder, name);
  file.create({ intermediates: true });
  try {
    await file.write(text);
    current();
    await shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle });
  } finally {
    if (folder.exists) folder.delete();
  }
}

/**
 * Shares the pending changes `read` returns. They're read only while
 * `signedIn` says the sign-in they belong to is current, so nothing of an
 * ended sign-in is read, written or shared.
 */
export async function sharePending(read: () => string, signedIn: () => boolean) {
  if (!signedIn()) throw new Error(signInChanged);
  await shareJson("fitness-pending.json", read(), "Export pending changes", signedIn);
}

/**
 * Deletes every export file left on this iPhone, including full account
 * exports with photos. The app calls this at launch, before any share sheet
 * can open, and whenever a sign-in ends, including when Fitness ends it.
 * Throws when a file is still there.
 */
export function clearExports() {
  cleared++;
  let failed: unknown = null;
  for (const entry of [exportsFolder(), ...earlierExports.map((name) => new File(Paths.cache, name))])
    try {
      if (entry.exists) entry.delete();
    } catch (error) {
      failed ??= error;
    }
  if (failed) throw failed;
}
