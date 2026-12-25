import { createFileRoute, Link } from "@tanstack/react-router";
import { cn } from "@bent/ui/utils";
import { PublicPage, PublicTitle } from "../components/ui/public-page";
import { textLinkVariants } from "../components/ui/text-link";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy · byo.fitness" },
      {
        name: "description",
        content:
          "What the byo.fitness iPhone app reads and keeps, including Apple Health nutrition, workouts and weigh-ins, where it sends data, what AI assistants you connect can read and how to disconnect, sign out or delete it.",
      },
    ],
  }),
  component: Privacy,
});

/** Spacing and colour for the policy's headings, paragraphs and lists. */
const heading = "mt-6 mb-0 border-t border-border pt-6 text-section-title";
const text = "m-0 max-w-[65ch] text-secondary-foreground";
const list = cn(text, "grid list-disc gap-2 pl-[1.25em]");

function Privacy() {
  return (
    <PublicPage className="content-start gap-3.5 pt-10 pb-16">
      <PublicTitle ket="default" className="mb-2">
        byo.fitness privacy
      </PublicTitle>
      <p className={text}>
        The byo.fitness iPhone app connects to your account at
        fitness.bent.build. You use it to plan and log training, food and
        bodyweight, and it can send the nutrition, weigh-ins and workouts you
        choose from Apple Health to the same account. This page covers what it
        reads, where that data goes, how it is kept and how to remove it.
      </p>

      <h2 className={heading}>Your byo.fitness account in the app</h2>
      <p className={text}>
        When you sign in, you approve the app to read and change your
        byo.fitness account: workouts, runs, meals, saved meals, weigh-ins,
        settings and equipment photos. Everything you enter in the app is saved
        to your account at fitness.bent.build. Clerk manages sign-in and stores
        your account ID, email address and any first or last name you provide.
        If you enter your age in byo.fitness, the app uses it to estimate your
        heart-rate zones. The app keeps its sign-in in the Keychain on that
        iPhone only.
      </p>
      <p className={text}>
        So the app opens without a connection, it keeps a copy of your account
        on the iPhone: your entries and settings, changes waiting to be saved,
        workout values you have typed but not saved yet, and equipment photos it
        has shown. The app asks iOS to leave this copy out of iCloud and
        computer backups. Signing out from the app's Settings deletes the
        sign-in, that copy and the photos from the iPhone. Changes and typed
        values that were still waiting are deleted too; the app warns you first
        and offers to export them. If your account doesn't open, Sign out on
        that screen ends the sign-in and leaves that copy on the iPhone; sign in
        and sign out from Settings to remove it. When byo.fitness has been
        updated and the app asks you to update it, install the current version
        first, then sign in and sign out from Settings to remove the copy.
      </p>

      <h2 className={heading}>The Apple Watch companion</h2>
      <p className={text}>
        The iPhone sends the current training plan or workout and your daily
        food totals and targets to your paired Apple Watch through Watch
        Connectivity. The watch can show the last plan or workout it received
        while your iPhone is out of reach. It shows food totals through the end
        of the day in your account's time zone. Set results and workout actions
        go back to the iPhone, which saves them to your byo.fitness account.
        Signing out clears the watch's copy when it receives the update from the
        iPhone.
      </p>

      <h2 className={heading}>What Apple Health sync reads</h2>
      <p className={text}>
        You choose each direction in Settings → Apple Health. While signed in to
        the connected account, you can import calories, protein, carbohydrates,
        total fat, fibre and available food names, and the start, end and
        duration of strength workouts. The iPhone sends these to your account
        with identifiers it creates to recognise repeated imports. The iPhone
        can also import these entries in the background:
      </p>
      <ul className={list}>
        <li>
          Weigh-ins: each body mass sample, with its time and weight in
          kilograms.
        </li>
        <li>
          Running workouts, and walking workouts if you turn on Walks: each
          one's start and end time, duration and distance.
        </li>
        <li>
          Run and walk details: heart rate, steps, active energy, running power,
          stride length, ground contact time, vertical oscillation, the effort
          score you gave the run, its weather, height climbed and descended, its
          pauses and planned steps, and the altitude along its GPS route.
        </li>
      </ul>
      <p className={text}>
        The app asks Apple Health for read access to body mass, workouts,
        walking and running distance, heart rate, steps, active energy, running
        power, stride length, ground contact time, vertical oscillation, workout
        effort and workout routes. You choose what to share on the Health
        permission screen and can change it at any time. A run syncs with the
        details you share.
      </p>
      <p className={text}>
        Once your byo.fitness account stores run details, the app sends each run
        with a summary of the details you allow Apple Health to share, for the
        run breakdown on the website and in the app: moving and total time,
        kilometre splits, each planned step's result, average and maximum heart
        rate, cadence, active energy, height climbed and descended, running
        power and form, weather, your effort score, and up to 120 points of
        distance, heart rate, cadence and elevation over the run. Elevation is
        sent as height above the run's lowest point. The app reads a run's GPS
        route on the iPhone for its altitude and to draw the route on a map in
        the run's results, and never sends the route's locations. To draw that
        map, the iPhone requests map images of the area from Apple Maps.
      </p>
      <p className={text}>
        When you share a run or workout from History, the app draws the share
        card or Flyover video on your device, and it goes only where you send
        it. A card or video that shows the route shows where you ran. Flyover
        requests 3D map and satellite imagery of the area from Apple Maps. To
        save a card or video to Photos, the iPhone asks for permission to add to
        your library. For equipment photos, byo.fitness reads only the images
        you select.
      </p>
      <p className={text}>
        During a strength workout, byo.fitness on Apple Watch records the
        workout in Apple Health with your permission. It reads heart rate and
        active energy to show them on the watch, and saves the strength workout
        with its active energy to Apple Health when the workout ends. These
        details stay in Apple Health and aren't sent to your byo.fitness
        account.
      </p>
      <p className={text}>
        During a structured run, byo.fitness on Apple Watch reads running
        distance to track steps and give pace feedback. With your permission, it
        saves the workout and completed steps to Apple Health. If you grant
        location access, the Watch saves the GPS route to Apple Health too. The
        route stays in Apple Health. If you connect Apple Health sync in
        Settings, byo.fitness imports the run with the summary described above.
      </p>

      <h2 className={heading}>Saving to Apple Health</h2>
      <p className={text}>
        If you turn on Save to Apple Health, the signed-in iPhone can write food
        names and recorded nutrients, body mass, run times and distances, and
        strength session times. It uses your selected history and includes
        entries from the website and assistants. With read access, it checks
        workout times and running distances for existing recordings. It updates
        or removes its own copies when your entries change. Turning off a
        category or disconnecting keeps the copies already saved.
      </p>

      <h2 className={heading}>Where it goes</h2>
      <p className={text}>
        The iPhone uploads your entries and Health samples to fitness.bent.build
        over HTTPS. Exercise illustrations also load from fitness.bent.build,
        and an exercise's tutorial opens on YouTube when you choose it. The app
        contains no analytics, advertising or crash-reporting services. Its logs
        on the iPhone hold status codes and counts, not Health values or
        entries.
      </p>
      <p className={text}>
        When you connect Apple Health in the app's Settings, the app uses your
        sign-in, which includes approval for iPhone sync, to get a device key
        from byo.fitness. The request includes a random ID the app made for this
        installation and the generic device name iOS provides, such as "iPhone".
        byo.fitness uses that name in the key's label. That key can import
        weigh-ins, runs and run details into your account and do nothing else:
      </p>
      <ul className={list}>
        <li>
          byo.fitness saves each new weigh-in and run as an entry. A weigh-in or
          run that matches one you already entered stays linked to your entry.
        </li>
        <li>
          Importing a run can change which of your entered runs an earlier
          Health run is paired with, the same way any Apple Health import does.
          When a closer match takes an entered run, byo.fitness saves the
          earlier Health run as its own entry.
        </li>
        <li>
          Each reply tells the app your account timezone and, for each sample it
          sent, whether byo.fitness added it, already had it or skipped it.
        </li>
        <li>
          The key cannot read your meals, training, notes or other entries, and
          cannot change your settings.
        </li>
      </ul>

      <h2 className={heading}>AI assistants</h2>
      <p className={text}>
        byo.fitness shares your data with an AI assistant only after you connect
        it. You add the byo.fitness connector in the assistant, sign in to
        byo.fitness and approve the permissions byo.fitness asks for. The
        company that runs the assistant then receives what the assistant reads
        from byo.fitness and handles it under its own privacy policy. Review the
        permissions and that policy before you approve.
      </p>
      <ul className={list}>
        <li>
          Permission to read your entries includes imported nutrition and
          strength summaries, and weigh-ins, runs and walks imported from Apple
          Health. The assistant can read each weigh-in's date and weight, each
          run's and walk's date, duration, distance and notes, and totals and
          averages worked out from them. When an import creates a run,
          byo.fitness adds the note "Apple Health". If it matches a run you
          already logged, byo.fitness keeps your original note and the assistant
          can read it.
        </li>
        <li>
          Plan access adds your goal, routines, equipment and any limitations
          you recorded. With read access as well, the assistant can compare your
          runs with their planned pace.
        </li>
        <li>
          Assistant connections never receive run details from Apple Health,
          such as heart rate, cadence, power, elevation or weather, or any
          route.
        </li>
        <li>
          An API key from Manage account → API keys gives whoever holds it the
          access it was made with. A key made without scopes has all four
          permissions. Keep keys out of chats.
        </li>
        <li>
          To stop sharing, remove the byo.fitness connection in the assistant or
          revoke the key under Manage account → API keys. Data an assistant has
          already read stays with its provider under that provider's policy.
        </li>
        <li>
          An AI agent built into your browser can read the byo.fitness page you
          have open, including any run details it shows, and byo.fitness pages
          let it use their controls.
        </li>
      </ul>

      <h2 className={heading}>How it is kept</h2>
      <p className={text}>
        byo.fitness stores your entries in a private database for your account.
        For each Health sample it has synced, it keeps the sample's time, the
        entry it became or matched, and for runs the distance and duration, so a
        later sync never adds the same sample twice. Entries stay until you
        change or remove them in byo.fitness, and removing a run removes its
        details. When the app connects, byo.fitness records a digest of the
        one-time sign-in token so the token cannot be used again. Once a record
        is more than two days old and its device key can no longer import,
        byo.fitness deletes it the next time any iPhone connects. byo.fitness
        keeps each installation ID with your account until you delete the
        account, so a new connection from the same iPhone replaces its earlier
        key.
      </p>
      <p className={text}>
        byo.fitness keeps equipment photos in private Cloudflare R2 storage that
        only byo.fitness can read, under names that don't identify you, and
        shows each photo only to your account. Removing a photo or deleting your
        account deletes it from that storage too.
      </p>
      <p className={text}>
        When you report a problem with an exercise illustration, byo.fitness
        keeps the exercise, the version of the illustration you were viewing,
        the reason you chose, your note and when you sent it, linked to your
        account. The app owner's list of reports leaves out the accounts that
        sent them, and the owner marks each report resolved once the
        illustration has been checked. Reports stay with your account and are
        part of its export.
      </p>
      <p className={text}>
        On the iPhone, the app keeps the Health sync device key in the Keychain
        on that device only. Its sync progress file holds Health query
        positions, the IDs of samples waiting to be sent and counts from recent
        syncs, and is excluded from backups. The app keeps query positions for
        food and strength with your local account data.
      </p>

      <h2 className={heading}>Disconnect or delete</h2>
      <ul className={list}>
        <li>
          Disconnect under Settings → Apple Health stops syncing and clears the
          app's sync progress on the iPhone straight away, then asks byo.fitness
          to revoke the device key. If that request does not go through, for
          example while the iPhone is offline, the app asks again when it next
          opens, comes to the foreground or is unlocked, after any wait
          byo.fitness asked for. If byo.fitness replies that the key is not an
          iPhone sync key, the app stops asking and shows a notice to revoke it
          yourself in byo.fitness under Manage account → API keys.
        </li>
        <li>
          To stop Apple Health sync remotely, revoke the iPhone's key under
          Manage account → API keys. The app checks the key before each
          signed-in sync, even when background imports are off. Sync key names
          start with "iPhone sync:". Several iPhones can have the same key name.
          If you have the iPhone you want to disconnect, use Settings → Apple
          Health → Disconnect on that iPhone.
        </li>
        <li>
          To stop the app reading Health data, open the Health app, tap your
          profile picture, choose Apps under Privacy, then byo.fitness, and turn
          off each type.
        </li>
        <li>
          Imported entries stay in byo.fitness after you disconnect. Remove
          nutrition in Food, weigh-ins in Progress → Bodyweight, and runs or
          strength workouts in Progress → History. Settings → Export account
          data and photos downloads everything your account holds.
        </li>
        <li>
          Sign out in the app's Settings to remove your account from the iPhone.
          Signing out does not disconnect Apple Health sync; disconnect it first
          if you want it to stop too.
        </li>
        <li>
          In Settings, choose{" "}
          <Link to="/delete-account" className={textLinkVariants()}>
            Delete account
          </Link>{" "}
          to permanently remove your sign-in and the data stored for your
          account. byo.fitness keeps a one-way digest of the old account ID to
          prevent queued sync from recreating the account. To remove offline
          copies, sign out of the iPhone app and clear byo.fitness site data in
          other browsers.
        </li>
      </ul>
    </PublicPage>
  );
}
