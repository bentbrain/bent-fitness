export type Guide = {
  id: string;
  /**
   * The illustration's revision. The sheet and thumbnail are served at paths
   * that include it, so a changed picture gets a new URL and no app shows a
   * cached older one. Empty while the exercise has no illustration: its
   * guide shows the setup, steps, cues and tutorial video.
   */
  revision: string;
  setup: string;
  illustrationAlt: string;
  steps: string[];
  avoid: string;
  video: string;
  credit: string;
};
export const guides: Guide[] = [
  {
    id: "squat",
    revision: "29e7c9a82d",
    illustrationAlt:
      "Goblet squat from the front and side, showing standing with the dumbbell cupped at the chest, squatting below parallel and standing again.",
    setup:
      "Hold one dumbbell upright against your upper chest, cupping its top end in both palms. Stand with feet about shoulder width, toes turned slightly out.",
    steps: [
      "Brace your trunk, keep your chest up and keep your whole foot on the floor.",
      "Sit your hips back and down between your knees, with knees following your toes. Go below parallel if you can keep that position.",
      "Press through the floor to stand tall with your hips fully straight. Breathe out as you rise.",
    ],
    avoid:
      "Keep heels down and elbows close. Reduce depth or load if your back rounds or your heels lift.",
    video: "MeIiIdhvXT4",
    credit: "Scott Herman · Goblet squat",
  },
  {
    id: "bench",
    revision: "ea0b563645",
    illustrationAlt:
      "Flat dumbbell bench press from the side and head end, showing the dumbbells close together above the chest, lowering with the upper arms about 45 degrees from the body and pressing back up.",
    setup:
      "Sit on a flat bench with the dumbbells on your thighs, then lie back and bring them over your chest. Plant your feet wide and pull your shoulder blades back and down.",
    steps: [
      "Hold the dumbbells above your chest with your wrists over your elbows.",
      "Lower them beside your lower chest, upper arms about 45 degrees from your body, until your elbows are just below your torso.",
      "Press up and slightly in so the dumbbells finish close together above your chest.",
    ],
    avoid:
      "Don't flare your elbows straight out or pin them to your sides. Use weights you can set up and put down safely, and avoid bouncing.",
    video: "Y_7aHqXeCfQ",
    credit: "Scott Herman · Dumbbell bench press",
  },
  {
    id: "row",
    revision: "efbb8da10e",
    illustrationAlt:
      "Bench-supported one-arm row from the side and front, with one knee and the same-side hand on the bench and the other foot on the floor, showing the hang, the pull toward the hip and the lowering.",
    setup:
      "Kneel with one knee on a flat bench, under your hip, and put the same hand on the bench under your shoulder with that arm straight. Stand the other foot on the floor out to the side. Hold a dumbbell in your free hand.",
    steps: [
      "Keep your back flat and close to parallel with the bench, chin tucked. Let the dumbbell hang below your shoulder.",
      "Set your shoulder blade, then pull your elbow up and back toward your hip, keeping your torso square.",
      "Lower slowly until your arm is straight and you feel a stretch across your back. Repeat on the other side.",
    ],
    avoid:
      "Keep shoulders level and avoid twisting or shrugging. Record the dumbbell weight and the reps for each side.",
    video: "KRN38chlkds",
    credit: "Scott Herman · Dumbbell single-arm row on bench",
  },
  {
    id: "rdl",
    revision: "b064cb2e29",
    illustrationAlt:
      "Dumbbell Romanian deadlift from the side and front three-quarter angle, showing standing with the dumbbells in front of the thighs, hinging to mid shin and standing again.",
    setup:
      "Stand with feet about shoulder width and a dumbbell in each hand, palms facing your thighs. Bend your knees slightly.",
    steps: [
      "Lift your chest, pull your shoulder blades together and brace your trunk.",
      "Push your hips back and slide the dumbbells down the front of your legs, keeping your back flat and knees only softly bent. Stop when your hamstrings are fully stretched, around mid shin.",
      "Drive your hips forward to stand tall. Breathe out and squeeze your glutes at the top.",
    ],
    avoid:
      "This is a hip hinge, not a squat. Keep the weights close to your legs and stop before your back rounds.",
    video: "FQKfr1YDhEk",
    credit: "Scott Herman · Dumbbell Romanian deadlift",
  },
  {
    id: "raise",
    revision: "6bef74adec",
    illustrationAlt:
      "Dumbbell lateral raise from the front and rear, showing the dumbbells at the sides, raising the arms out to about chin height and lowering.",
    setup:
      "Stand with feet about hip width and knees slightly bent. Hold light dumbbells at your sides, palms facing in, and set your shoulder blades back and down.",
    steps: [
      "Raise both arms out to your sides with soft elbows and straight wrists. Breathe out as you lift.",
      "Stop with your hands around chin height, palms facing the floor.",
      "Lower the dumbbells back to your sides under control.",
    ],
    avoid:
      "Avoid swinging the weights or shrugging toward your ears. Stop lower if your shoulders hurt.",
    video: "3VcKaXpzqRo",
    credit: "Scott Herman · Lateral raise",
  },
  {
    id: "plank",
    revision: "17aa5ff4f4",
    illustrationAlt:
      "Forearm plank from the side and front three-quarter angle, showing the start on hands and knees, a straight-body hold on the forearms and toes and lowering the knees to finish.",
    setup:
      "Start on your hands and knees. Step your feet back onto your toes, feet close together, then lower onto one forearm at a time with elbows under your shoulders and hands together.",
    steps: [
      "Tense your glutes, legs, arms and abdomen hard.",
      "Keep your head, shoulders, hips and ankles in one line. Pull your elbows and toes toward each other without moving them, and keep breathing.",
      "End the hold when you can no longer keep the tension or your hips start to sag.",
    ],
    avoid:
      "Log seconds, not reps. To practise, hold for less time or keep your knees on the floor.",
    video: "fqzUlmyTpJk",
    credit: "Scott Herman · Plank",
  },
  {
    id: "split",
    revision: "a40b90dbf7",
    illustrationAlt:
      "Stationary split squat with dumbbells from the side and front three-quarter angle, showing the split stance, lowering until the back knee nearly touches the floor and rising with the feet in place.",
    setup:
      "Hold a dumbbell at each side. Take one long step back, feet about hip width apart side to side. Keep your front foot flat and your back heel raised.",
    steps: [
      "Lower straight down slowly until your back knee nearly touches the floor, most of your weight through your front foot.",
      "Keep your torso tall with a slight forward lean and your front foot planted.",
      "Push through your front foot to rise, keeping a slight bend in the front knee. Complete both sides.",
    ],
    avoid:
      "Keep your feet in the same spots for every rep. Practise without weights first, and use light fingertip support if balance limits you.",
    video: "4bNQITw0VdY",
    credit: "E3 Rehab · Split squat, weighted version at 1:34",
  },
  {
    id: "incline",
    revision: "ba7ee24c9b",
    illustrationAlt:
      "Low-incline dumbbell press from the side and head end, showing the dumbbells above the chest, lowering to the middle of the chest and pressing back up.",
    setup:
      "Set the bench to a low incline, around 15–30 degrees. Sit with the dumbbells on your thighs, then lie back with head, upper back and hips on the bench and feet flat.",
    steps: [
      "Lift your chest and set your shoulder blades back. Hold the dumbbells above your chest, wrists over elbows.",
      "Lower them to the middle of your chest, level with your nipples, with elbows bent about 90 degrees.",
      "Press up and slightly in, breathing out, so the dumbbells finish close together above your chest.",
    ],
    avoid:
      "Don't lower toward your collarbones. Keep the incline low and your hips on the bench.",
    video: "8iPEnn-ltC8",
    credit: "Scott Herman · Incline dumbbell press",
  },
  {
    id: "press",
    revision: "6c5b3888ba",
    illustrationAlt:
      "Seated dumbbell shoulder press from the front and side, showing elbows at about 90 degrees with the dumbbells at ear height, pressing overhead and lowering against a tall backrest.",
    setup:
      "Set the bench upright and sit with hips, back and head against it, feet flat. Lift the dumbbells from your thighs one at a time to ear height, palms facing forward.",
    steps: [
      "Brace your trunk and keep your ribs down. Hold your elbows at about 90 degrees, slightly in front of your body.",
      "Press the dumbbells up until your arms are nearly straight and the weights are close together overhead. Breathe out as you press.",
      "Lower slowly until your elbows are back at about 90 degrees.",
    ],
    avoid:
      "Avoid arching your lower back or flaring your elbows straight out to the sides. Use a weight you can bring to your shoulders safely.",
    video: "qEwKCR5JCog",
    credit: "Scott Herman · Dumbbell shoulder press",
  },
  {
    id: "curl",
    revision: "98c4b0724d",
    illustrationAlt:
      "Dumbbell hammer curl from the front and side, showing palms facing in, curling with the elbows just in front of the hips and lowering.",
    setup:
      "Stand with feet about shoulder width and knees soft. Hold a dumbbell in each hand, palms facing in, elbows just in front of your hips.",
    steps: [
      "Keep your upper arms still and curl both dumbbells until your elbows are just past 90 degrees. Breathe out as you curl.",
      "Keep your palms facing in and your wrists straight.",
      "Lower slowly, stopping with a slight bend still in your elbows.",
    ],
    avoid:
      "Avoid swinging your body. Record the weight of one dumbbell; each arm does the logged reps.",
    video: "zC3nLlEvin4",
    credit: "Scott Herman · Hammer curl",
  },
  {
    id: "barbell-back-squat",
    revision: "2028c2c7f9",
    illustrationAlt:
      "Barbell back squat from the side and front, showing standing with the bar on the upper back, squatting until the hip crease is just below the knees and rising halfway back up.",
    setup:
      "Set the bar in the rack at chest height. Step under it, rest it across your upper back and grip it as narrow as your shoulders allow. Stand it up, take a few steps back and set your feet just outside hip width, toes turned slightly out.",
    steps: [
      "Pull your shoulder blades down and back so the bar sits on the muscle, not your neck. Take a big breath and brace.",
      "Push your hips back and your knees forward over your toes. Keep your chest up and the bar over the middle of your feet. Lower until your hip crease is level with or below your knees.",
      "Press evenly through your whole foot to stand, hips and chest rising together. Breathe out at the top.",
    ],
    avoid:
      "Keep your knees in line with your toes and your heels down. Use a depth you can control with a flat back. In a rack with safety arms, set them just below your lowest point.",
    video: "aOzrA4FgnM0",
    credit: "Max Euceda · Barbell back squat",
  },
  {
    id: "barbell-bench-press",
    revision: "f2f56e4004",
    illustrationAlt:
      "Barbell bench press from the side and head end, showing the bar held over the shoulders, lowered to touch the lower chest and pressed back up.",
    setup:
      "Set the bar on the rack hooks at about three quarters of your arm's length above the bench. Lie down with your eyes under the bar and plant your feet with your heels behind your knees. Keep a small arch in your lower back, with your head, upper back and glutes on the bench. Grip the bar a little wider than shoulder width.",
    steps: [
      "Pull your shoulder blades back and down into the bench. Lift the bar off the hooks and bring it over your shoulders with your arms straight.",
      "Breathe in and lower the bar to the bottom of your breastbone. Keep your forearms vertical and your elbows about 45 degrees from your body.",
      "Press the bar up and slightly back over your shoulders. Keep your head, upper back and glutes on the bench.",
    ],
    avoid:
      "Keep your wrists stacked over your elbows. Avoid bouncing the bar off your chest or lifting your hips. Use a spotter or safety arms when the weight is heavy.",
    video: "lWFknlOTbyM",
    credit: "Max Euceda · Barbell bench press",
  },
  {
    id: "barbell-deadlift",
    revision: "5c147fc5f1",
    illustrationAlt:
      "Conventional barbell deadlift from the side and front three-quarter angle, showing the set position over the bar, standing tall at lockout and lowering the bar back to the floor.",
    setup:
      "Stand with your feet about hip width and the bar over the middle of your feet, where your laces sit. Bring your shins close to the bar. Grip it just outside your legs, where the knurling begins, with both palms facing you.",
    steps: [
      "Sit your hips back and down until your hands reach the bar. Brace your trunk and set your shoulders before the bar leaves the floor.",
      "Push through the floor and stand up, keeping the bar close to your shins and thighs. Finish tall with hips and knees straight.",
      "Lower the bar along the same path back to the floor under control.",
    ],
    avoid:
      "Keep your back flat from start to finish. Avoid jerking the bar off the floor or leaning back at the top.",
    video: "GxsLrTzyGUU",
    credit: "PureGym · Conventional deadlift",
  },
  {
    id: "barbell-romanian-deadlift",
    revision: "19d74b836c",
    illustrationAlt:
      "Barbell Romanian deadlift from the side and front three-quarter angle, showing standing tall with the bar at the thighs, hinging until the bar reaches mid-shin and standing again.",
    setup:
      "Stand at the bar with feet shoulder width apart, toes slightly out and the bar over the middle of your feet. Grip it just outside your thighs and deadlift it to standing.",
    steps: [
      "Stand tall with your chest up and your back tight. Squeeze your glutes.",
      "Push your hips back with a slight knee bend and keep your shins vertical. Lower the bar straight down close to your legs, to around mid-shin. Stop before your back starts to round.",
      "Drive your hips forward to stand, keeping the bar close. Squeeze your glutes at the top without leaning back.",
    ],
    avoid:
      "This is a hip hinge. Avoid pushing your knees forward, letting your hips drop into a squat or rounding your lower back.",
    video: "3VXmecChYYM",
    credit: "Max Euceda · Barbell Romanian deadlift",
  },
  {
    id: "pull-up",
    revision: "51e1aaf439",
    illustrationAlt:
      "Overhand pull-up from the rear and side, showing a dead hang, pulling the chest up toward the bar and lowering back to a dead hang.",
    setup:
      "Grip the bar with your palms facing forward, hands a little outside shoulder width. Hang with your arms straight, knees slightly bent and ankles crossed behind you, body tight.",
    steps: [
      "Start from a dead hang. Flex your glutes and brace so your body stays still.",
      "Pull yourself up, bringing your chest as high toward the bar as you can.",
      "Lower under control all the way to a dead hang with straight arms.",
    ],
    avoid:
      "Avoid swinging or kicking. Record any added weight; 0 means bodyweight only. Use a band or an assisted machine until you can do a full rep on your own.",
    video: "ylVmNQlKdAI",
    credit: "Scott Herman · Pull-up",
  },
  {
    id: "dip",
    revision: "ff52f45782",
    illustrationAlt:
      "Parallel bar dip from the side and front, showing support on straight arms, lowering until the elbows are bent about 90 degrees and pressing back up.",
    setup:
      "Grip the parallel bars just wider than your shoulders and push up until your arms are straight. Bend your knees and keep your feet together or crossed behind you.",
    steps: [
      "Push your shoulders down away from your ears. Brace and tilt your upper body slightly forward with your knees under your hips.",
      "Bend your elbows and lower yourself, keeping them tucked in. Go down until your elbows are bent about 90 degrees and your upper arms are roughly parallel to the floor, or as far as your shoulders allow without pain.",
      "Drive your palms down to press back up until your arms are straight.",
    ],
    avoid:
      "Keep the same forward tilt on the way down and up. Avoid shrugging or letting your elbows flare. Start with a band or an assisted dip machine if needed, and record any added weight.",
    video: "TrJVszDm7ik",
    credit: "Max Euceda · Bodyweight dip",
  },
  {
    id: "lat-pulldown",
    revision: "3542da3c35",
    illustrationAlt:
      "Lat pulldown from the side and rear, showing straight arms on a wide bar, pulling the bar to the upper chest with a slight lean back and returning.",
    setup:
      "Set the knee pad so your thighs fit snugly under it. Stand and grip the long bar with your palms facing forward, hands wider than your shoulders. Sit down with your feet flat and your thighs under the pad.",
    steps: [
      "Start with your arms straight. Lift your chest and lean back slightly.",
      "Pull your elbows down and back to bring the bar to your upper chest.",
      "Let the bar rise under control until your arms are straight again.",
    ],
    avoid:
      "Pull the bar in front of your head, not behind your neck. Avoid rocking your body back to move the weight.",
    video: "rpkWBC1gCcE",
    credit: "Tim Bullici · Lat pull-down",
  },
  {
    id: "triceps-pushdown",
    revision: "163a78e8bd",
    illustrationAlt:
      "Cable triceps pushdown from the side and front, showing the hands at chest height with elbows at the sides, pushing down to straight arms and returning.",
    setup:
      "Hook an EZ bar on a high pulley so it hangs just above your chin. Grip it with your palms facing down, hands at shoulder width or narrower. Take a few steps back and lean your upper body slightly forward with soft knees.",
    steps: [
      "Keep your elbows close to your sides and bring your hands to chest height. Keep your shoulders back.",
      "Push the bar down by straightening your elbows until your arms are straight. Hold briefly.",
      "Let the bar rise slowly until your hands return to chest height.",
    ],
    avoid:
      "Let your elbows move only slightly and keep your torso steady. Avoid flaring your elbows or leaning over the bar to push with your body.",
    video: "-zLyUAo1gMw",
    credit: "Max Euceda · Cable tricep pushdown",
  },
  {
    id: "barbell-overhead-press",
    revision: "",
    illustrationAlt:
      "Standing barbell overhead press from the side and front, showing the bar resting on the upper chest, pressed overhead with straight arms and lowered to forehead height.",
    setup:
      "Set the bar in the rack at chest height. Grip it just outside shoulder width, bring your elbows under the bar and rest it on your upper chest. Step back and stand with feet shoulder width apart, toes slightly out.",
    steps: [
      "Squeeze your glutes and brace. Point your elbows down and slightly forward so your forearms are vertical under your hands.",
      "Press the bar straight up. Tilt your head back to let it pass your chin, then bring your head forward under the bar. Finish with arms straight and the bar over your shoulders.",
      "Lower the bar straight down to your upper chest, tilting your head back again as it passes.",
    ],
    avoid:
      "Keep your body vertical. Avoid arching your lower back, pressing the bar forward or flaring your elbows wide.",
    video: "KP1sYz2VICk",
    credit: "Max Euceda · Barbell overhead press",
  },
  {
    id: "barbell-bent-over-row",
    revision: "",
    illustrationAlt:
      "Barbell bent-over row from the side and front three-quarter angle, showing the hinged start with straight arms, the bar pulled to the lower torso and lowered again.",
    setup:
      "Grip the bar with your palms facing you, hands about shoulder width. Lift it to standing and set your feet just outside hip width. Hinge your hips back with a slight knee bend until the bar hangs below your shoulders and your back is flat.",
    steps: [
      "Let your arms hang straight and your shoulder blades spread. Keep your eyes down and your shins vertical.",
      "Drive your elbows back toward your hips and pull the bar to your lower torso. Squeeze your shoulder blades together at the top.",
      "Lower the bar until your arms are straight, keeping your back flat and your torso still.",
    ],
    avoid:
      "Keep your torso angle the same on every rep. Avoid standing up as you pull or rounding your back. The linked video also shows a wide grip; this guide follows the shoulder-width grip.",
    video: "FWJR5Ve8bnQ",
    credit: "Max Euceda · Bent-over barbell row, narrow grip",
  },
  {
    id: "barbell-hip-thrust",
    revision: "",
    illustrationAlt:
      "Barbell hip thrust from the side and front three-quarter angle, showing the upper back on a bench with the bar over the hips, lifting the hips to a straight line from shoulders to knees and lowering.",
    setup:
      "Sit on the floor with your upper back against the side of a sturdy bench. Roll a loaded barbell over your hips. Bend your knees and set your feet flat, about shoulder width apart.",
    steps: [
      "Rest your shoulder blades on the bench edge and tuck your chin. Hold the bar in place with both hands.",
      "Drive through your heels and squeeze your glutes to lift your hips. Stop when your shoulders, hips and knees form a straight line, and hold briefly.",
      "Lower your hips toward the floor under control.",
    ],
    avoid:
      "Finish the lift by extending your hips. Avoid arching your lower back at the top or pushing with your toes. A bar pad makes the bar more comfortable on your hips.",
    video: "pBH7pKHn-dI",
    credit: "Buff Dudes · Barbell hip thrust",
  },
  {
    id: "leg-press",
    revision: "",
    illustrationAlt:
      "Seated leg press from the side and from a high three-quarter angle above the seat, showing the knees bent at about 90 degrees, pressing the footplate away until the legs are nearly straight and returning.",
    setup:
      "Set the seat so your knees bend to about 90 degrees with your feet on the footplate. Sit with your back and hips against the pads. Place your feet flat, hip width apart, in the middle of the plate. Hold the side handles.",
    steps: [
      "Keep your back and hips against the seat and brace your trunk.",
      "Press the footplate away through your whole foot until your legs are almost straight.",
      "Let your knees bend under control back to about 90 degrees.",
    ],
    avoid:
      "Stop just short of locking your knees. Avoid lifting your hips off the seat or letting your knees cave inward.",
    video: "uRFWe2nOUjg",
    credit: "Tim Bullici · Seated leg press",
  },
  {
    id: "leg-extension",
    revision: "",
    illustrationAlt:
      "Leg extension machine from the side and front three-quarter angle, showing seated with knees bent, extending the legs straight and lowering.",
    setup:
      "Adjust the backrest so the backs of your knees sit at the front edge of the seat, in line with the machine's pivot. Set the roller pad on the front of your lower shins, just above your ankles. Sit back and hold the side handles.",
    steps: [
      "Keep your back against the pad and your thighs flat on the seat.",
      "Straighten your knees to lift the pad until your legs are straight.",
      "Lower under control until your knees are bent to about 90 degrees.",
    ],
    avoid:
      "Move at a steady pace without kicking the weight up. Keep your hips on the seat.",
    video: "0MF2H-T0lyE",
    credit: "Tim Bullici · Leg extension",
  },
  {
    id: "lying-leg-curl",
    revision: "",
    illustrationAlt:
      "Lying leg curl from the side and rear three-quarter angle, showing lying face down with nearly straight legs, curling the heels toward the glutes and lowering.",
    setup:
      "Lie face down on the bench with your knees just past its edge, in line with the machine's pivot. Set the roller pad on the back of your lower legs, just above your heels. Hold the front handles.",
    steps: [
      "Press your hips into the bench and keep your upper body still on the pad.",
      "Curl your heels toward your glutes as far as you can control.",
      "Lower slowly until your legs are almost straight.",
    ],
    avoid:
      "Keep your hips down on the bench. Avoid swinging the weight or letting it drop at the bottom.",
    video: "i6m3Vp9H40Y",
    credit: "Tim Bullici · Lying hamstring curl",
  },
  {
    id: "machine-chest-press",
    revision: "",
    illustrationAlt:
      "Machine chest press from the side and front, showing the handles beside the lower chest, pressing forward to straight arms and returning.",
    setup:
      "Set the seat so the handles line up with your lower chest. Sit tall with your back against the pad and your feet flat. Grip the horizontal handles with straight wrists.",
    steps: [
      "Pull your shoulder blades back and lift your chest. Keep your elbows behind your hands.",
      "Press the handles forward until your arms are straight, keeping your upper back on the pad.",
      "Let the handles come back under control, drawing your shoulder blades together as they return.",
    ],
    avoid:
      "Keep your wrists straight and your chest up. Avoid flaring your elbows wide or pushing your shoulders forward off the pad.",
    video: "gNBU7hmW2EU",
    credit: "Tim Bullici · Chest press machine",
  },
  {
    id: "machine-shoulder-press",
    revision: "",
    illustrationAlt:
      "Machine shoulder press from the front and side, showing the handles just above the shoulders, pressing overhead to straight arms and lowering to just below ear level.",
    setup:
      "Set the seat so the handles sit just above your shoulders when you sit down. Sit with your back against the pad. Grip the wide handles with your elbows directly under your hands and wrists straight.",
    steps: [
      "Sit upright, breathe in and brace.",
      "Press the handles up until your arms are straight, without forcing your elbows to lock.",
      "Lower until your hands are just below ear level, then press again.",
    ],
    avoid:
      "Keep your elbows under your hands and your hips on the seat. Avoid sliding forward and arching your back. If your elbows drift outward, use the machine's front handles.",
    video: "BAZkFGeUy5U",
    credit: "Tim Bullici · Shoulder press machine",
  },
  {
    id: "seated-cable-row",
    revision: "",
    illustrationAlt:
      "Seated cable row from the side and rear three-quarter angle, showing an upright torso with the arms reaching forward, pulling the close-grip handle to the lower torso and returning.",
    setup:
      "Attach a close-grip handle. Sit on the bench, put your feet on the footplates and slide back until your legs are almost straight with soft knees. Hold the handle with your palms facing each other.",
    steps: [
      "Sit tall with a neutral spine, chest up and shoulders down.",
      "Pull the handle to your lower torso, keeping your elbows close to your sides. Squeeze your shoulder blades together.",
      "Let your arms reach forward under control, stopping short of straight elbows and keeping your shoulder blades set, while your torso stays upright.",
    ],
    avoid:
      "Keep your torso still. Avoid leaning back to pull or rounding forward as the handle returns.",
    video: "GZbfZ033f74",
    credit: "Scott Herman · Seated low row",
  },
  {
    id: "face-pull",
    revision: "",
    illustrationAlt:
      "Cable face pull from the side and rear, showing straight arms reaching toward a chest-height pulley, pulling the rope up to beside the face with elbows high and returning.",
    setup:
      "Attach a rope to a pulley set at about chest height. Hold one end in each hand with your palms facing down. Step back until your arms are straight and stand with feet about shoulder width and soft knees.",
    steps: [
      "Stand tall with your chest up and your arms straight toward the pulley.",
      "Pull the rope up toward your face, spreading the ends apart. Lead with your elbows, keeping them high and wide, until your hands are beside your cheeks.",
      "Straighten your arms under control back toward the pulley.",
    ],
    avoid:
      "Use a light weight and move slowly. Keep your elbows high and wide as you pull, and avoid leaning back.",
    video: "rep-qVOkqgk",
    credit: "Scott Herman · Cable face pull",
  },
  {
    id: "cable-fly",
    revision: "",
    illustrationAlt:
      "Cable chest fly from the front and side, showing a staggered stance between two hip-height pulleys, arms open wide, hands meeting just below the chest and opening again.",
    setup:
      "Set both pulleys at about hip height with a single handle on each. Take a handle in each hand and step forward into a staggered stance. Bend your front knee, keep your back leg straight and rise onto the back toes.",
    steps: [
      "Lift your chest, keep your spine neutral and hold a slight bend in your elbows.",
      "Bring your hands together in a wide arc until they meet just below your chest. Breathe out as they come in.",
      "Open your arms under control until your hands are just below chest height, arms sloping slightly down, keeping the same elbow bend.",
    ],
    avoid:
      "Keep your elbow angle fixed. If you have to bend your arms to move the weight, use a lighter one. Avoid letting your arms travel too far behind you.",
    video: "WEM9FCIPlxQ",
    credit: "Scott Herman · Middle cable chest fly",
  },
  {
    id: "pallof-press",
    revision: "",
    illustrationAlt:
      "Cable Pallof press from the front and side, showing a side-on stance to a chest-height pulley, pressing the handle straight out from the chest and returning without the torso turning.",
    setup:
      "Set the pulley at chest height with a single handle. Hold it with both hands and take two or three small steps out to the side so the cable pulls across your body. Stand with feet a little wider than shoulder width and soft knees.",
    steps: [
      "Brace your abs and hold the handle against the middle of your chest. Keep your hips and shoulders square.",
      "Press the handle straight out until your arms are straight. Hold for two seconds without letting the cable turn you.",
      "Bring the handle back to your chest under control. Repeat facing the other way.",
    ],
    avoid:
      "Only your arms move. Use a weight light enough that your hips and shoulders stay still, and avoid rushing the reps. Record the reps for each side.",
    video: "_2xWmYNnFS8",
    credit: "Colossus Fitness · Pallof press",
  },
  {
    id: "bodyweight-squat",
    revision: "",
    illustrationAlt:
      "Bodyweight squat from the side and front, showing standing with the arms crossed over the chest, squatting until the thighs are about parallel with the floor and standing back up.",
    setup:
      "Stand with your feet about shoulder width apart. Cross your arms over your chest with each hand on the opposite shoulder. Keep your chest up and your shoulders down.",
    steps: [
      "Push your hips back and bend your knees to squat down, keeping your back straight.",
      "Lower until your thighs are about parallel with the floor, with your heels flat and your knees in line with your toes.",
      "Push through your whole foot to stand up straight.",
    ],
    avoid:
      "Avoid lifting your heels, rounding your back or letting your knees cave inward. To practise, squat only as low as you can control.",
    video: "m0GcZ24pK6k",
    credit: "Bupa · Bodyweight squat",
  },
  {
    id: "reverse-lunge",
    revision: "",
    illustrationAlt:
      "Reverse lunge from the side and front three-quarter angle, showing standing with the hands at the chest, stepping back until the back knee nearly touches the floor and returning to standing.",
    setup:
      "Stand tall with your feet about hip width apart. Clasp your hands in front of your chest.",
    steps: [
      "Take a long step straight back with one foot, landing on the ball of that foot.",
      "Lower until your back knee nearly touches the floor, with your front knee bent about 90 degrees over your front foot and your torso upright.",
      "Push through your front foot to stand and bring your back foot forward beside it. Complete both sides.",
    ],
    avoid:
      "Keep your front foot planted and avoid letting your front knee cave inward. Record the reps for each side. To practise, step back a shorter distance and lower only partway.",
    video: "Ry-wqegeKlE",
    credit: "Dr. Carl Baird · Reverse lunge",
  },
  {
    id: "lateral-lunge",
    revision: "",
    illustrationAlt:
      "Lateral lunge from the front and front three-quarter angle, showing a wide stance with the hands at the chest, shifting into one bent knee with the other leg straight and pushing back to the middle.",
    setup:
      "Stand with your feet about twice hip width apart, toes pointing forward and both feet flat. Clasp your hands in front of your chest.",
    steps: [
      "Shift your weight onto one leg and bend that knee, pushing your hips back. Keep the other leg straight.",
      "Hold briefly with your bent knee in line with your toes, your chest up and both feet flat.",
      "Push through the bent leg's foot to straighten your knee and return to the middle. Complete both sides.",
    ],
    avoid:
      "Keep both feet flat and avoid letting your bent knee cave inward. Record the reps for each side. To practise, use a narrower stance and bend your knee less.",
    video: "u1K3p7YS31g",
    credit: "Hinge Health · Lateral lunge",
  },
  {
    id: "bodyweight-split-squat",
    revision: "",
    illustrationAlt:
      "Bodyweight split squat from the side and front three-quarter angle, showing the split stance with the hands at the chest, lowering the back knee toward the floor and rising with the feet in place.",
    setup:
      "Stand with your feet together, then take one step back so your feet are about hip width apart side to side. Keep your front foot flat and your back heel raised. Hold your hands together in front of your chest.",
    steps: [
      "Lower your back knee straight down toward the floor, keeping your torso tall.",
      "Go as low as you can control, until your back knee is just above the floor, with your front knee over your front foot.",
      "Push through your front foot to stand back up, keeping your feet in place. Complete both sides.",
    ],
    avoid:
      "Avoid placing your feet in one line, which makes balancing harder. Hold a door handle or other support if balance limits you. Record the reps for each side.",
    video: "PmcMG7iSjpo",
    credit: "Dr. Carl Baird · Split squat",
  },
  {
    id: "wall-sit",
    revision: "",
    illustrationAlt:
      "Wall sit from the side and front three-quarter angle, showing leaning back against a wall, a hold with the thighs parallel with the floor and sliding back up the wall to finish.",
    setup:
      "Stand with your back against a wall and walk your feet about two feet out, hip width apart. Brace your core.",
    steps: [
      "Slide down the wall until your thighs are about parallel with the floor.",
      "Adjust your feet so your knees sit directly above your ankles. Keep your back flat against the wall and your hands on your thighs, and keep breathing.",
      "Hold, then press your hands on the wall to slide back up.",
    ],
    avoid:
      "Log seconds, not reps. Avoid putting your weight in your toes, letting your knees move past your toes or arching your back away from the wall. To practise, slide only partway down.",
    video: "JaZNYM3zAP0",
    credit: "Well+Good · Wall sit",
  },
  {
    id: "glute-bridge",
    revision: "",
    illustrationAlt:
      "Glute bridge from the side and from beyond the feet, showing lying on the back with knees bent, lifting the hips into a straight line from shoulders to knees and lowering slowly.",
    setup:
      "Lie on your back with your knees bent and your feet flat on the floor, hip width apart and close to your bottom. Rest your arms by your sides, palms down.",
    steps: [
      "Push through your feet and squeeze your glutes to lift your bottom off the floor.",
      "Stop when your shoulders, hips and knees form a straight line. Keep your back straight.",
      "Lower your bottom slowly back to the floor.",
    ],
    avoid:
      "Avoid arching your lower back at the top, pushing up with your arms or letting your knees fall in or out.",
    video: "XLXGydU5DdU",
    credit: "Bupa · Glute bridge",
  },
  {
    id: "single-leg-glute-bridge",
    revision: "",
    illustrationAlt:
      "Single-leg glute bridge from the side and from beyond the feet, showing lying on the back with one foot planted and the other leg straight, lifting the hips into a straight line and lowering slowly.",
    setup:
      "Lie on your back with your knees bent and your feet flat. Rest your arms by your sides, palms down. Straighten one leg and lift it so your thighs are level.",
    steps: [
      "Push through your planted foot and squeeze your glutes to lift your hips until your shoulders, hips and knee form a straight line.",
      "Hold for a moment with your hips level and your raised leg straight. Use your arms on the floor for balance.",
      "Lower your hips slowly to the floor. Complete both sides.",
    ],
    avoid:
      "Avoid arching your lower back, letting one hip drop or pushing up with your arms. Record the reps for each side.",
    video: "AVAXhy6pl7o",
    credit: "MedStar Health · Single-leg glute bridge",
  },
  {
    id: "single-leg-calf-raise",
    revision: "",
    illustrationAlt:
      "Single-leg calf raise from the side and rear three-quarter angle, showing standing on one foot with a hand on a chair back, rising onto the ball of the foot and lowering slowly.",
    setup:
      "Stand just behind a sturdy chair or beside a countertop and rest one hand on it for balance. Point your toes forward and lift one foot off the floor behind you.",
    steps: [
      "Breathe out and push up onto the ball of your standing foot as high as you can.",
      "Keep your knee straight and your ankle in line as you rise. Use your calf rather than swinging your hips.",
      "Breathe in and lower your heel slowly to the floor. Complete both sides.",
    ],
    avoid:
      "Avoid leaning on your hand, dropping down quickly or letting your ankle roll in or out. Record the reps for each side.",
    video: "kZSJlG6ntWg",
    credit: "Wellen · Single-leg calf raise",
  },
  {
    id: "push-up",
    revision: "",
    illustrationAlt:
      "Push-up from the side and front three-quarter angle, showing a straight-arm start on the hands and toes, lowering until the chest is just above the floor and pressing back up with the body in one line.",
    setup:
      "Place your hands flat on the floor about shoulder width apart, wrists under your shoulders and fingers forward. Step your feet back together onto your toes so your body is straight from head to ankles.",
    steps: [
      "Squeeze your glutes and brace your abdomen so your hips stay in line with your shoulders.",
      "Bend your elbows, keeping them angled back rather than out to the sides, and lower until your chest is just above the floor.",
      "Push the floor away until your arms are straight, moving your whole body as one piece.",
    ],
    avoid:
      "Avoid letting your hips sag or pike up, flaring your elbows out wide or cutting the range short. To practise, do incline or knee push-ups first.",
    video: "IODxDxX7oi4",
    credit: "Calisthenicmovement · Push-up",
  },
  {
    id: "incline-push-up",
    revision: "",
    illustrationAlt:
      "Incline push-up on a counter-height table from the side and front three-quarter angle, showing a straight-arm lean with the hands on the table edge, lowering the chest to the edge and pressing back.",
    setup:
      "Stand facing a sturdy counter or table about hip height. Place your hands on its edge about shoulder width apart, then step your feet back together until your body is straight from head to heels.",
    steps: [
      "Brace your abdomen and glutes so your body stays in one line.",
      "Bend your elbows, keeping them back close to your sides, and lower your chest until it is just above the edge.",
      "Press through your hands back to straight arms.",
    ],
    avoid:
      "Avoid letting your hips sag or bending at the waist. Use a surface that won't slide. To make it harder, use a lower surface; to make it easier, use a higher one or a wall.",
    video: "GDTFPZFz960",
    credit: "Husky Orthopaedics · Counter push-up",
  },
  {
    id: "knee-push-up",
    revision: "",
    illustrationAlt:
      "Knee push-up from the side and front three-quarter angle, showing a straight-arm start on the hands and knees with the body in one line, lowering the chest to just above the mat and pressing back up.",
    setup:
      "Kneel on a mat and place your hands flat about shoulder width apart, under your shoulders. Walk your hands forward until your body is straight from your knees to your head. Tuck your toes under or rest them flat.",
    steps: [
      "Brace your abdomen and keep your hips in line with your knees and shoulders.",
      "Bend your elbows, keeping them angled back, and lower slowly until your chest is just above the mat.",
      "Push back up to straight arms, moving your body as one piece.",
    ],
    avoid:
      "Avoid bending at the hips, letting your back sag or flaring your elbows out wide. Lower only as far as you can without pain.",
    video: "RWS6Q4IPO-8",
    credit: "Husky Orthopaedics · Knee push-up",
  },
  {
    id: "pike-push-up",
    revision: "",
    illustrationAlt:
      "Pike push-up from the side and front three-quarter angle, showing an inverted V on the hands and toes, lowering the head to just in front of the hands and pressing back up with the hips high.",
    setup:
      "Place your hands on the floor a little wider than shoulder width, fingers spread. Walk your feet in, about hip width apart, and push your hips up so your body forms an upside-down V. Rise onto your toes with your legs straight.",
    steps: [
      "Push the floor away so your arms and back form one long line from your hands to your hips. Look down at the floor.",
      "Bend your elbows at about 45 degrees from your body and lower the top of your head to just above the floor, a little in front of your hands.",
      "Press back up to straight arms, keeping your hips high.",
    ],
    avoid:
      "Avoid letting your hips drop into a push-up, flaring your elbows out wide or lowering your head between or behind your hands. To practise, lower part way.",
    video: "226O2XfevJ0",
    credit: "Calixpert · Pike push-up",
  },
  {
    id: "dead-bug",
    revision: "",
    illustrationAlt:
      "Dead bug from the side and a raised three-quarter angle, showing the arms pointing at the ceiling with the hips and knees at 90 degrees, reaching one arm overhead as the opposite leg straightens, and switching sides.",
    setup:
      "Lie on your back on a mat. Reach both arms straight up toward the ceiling. Lift your feet off the floor with your hips and knees bent to 90 degrees.",
    steps: [
      "Brace your abs and press your lower back flat into the floor.",
      "Slowly reach one arm overhead as you straighten the opposite leg. Stop with your hand and heel hovering a few inches above the floor.",
      "Hold briefly, then bring them back to the start. Repeat with the other arm and leg.",
    ],
    avoid:
      "Keep your lower back on the floor; shorten the reach if it starts to arch. Avoid rushing. Each side counts as one rep.",
    video: "GbSC02oU3To",
    credit: "Hinge Health · Dead bug",
  },
  {
    id: "side-plank",
    revision: "",
    illustrationAlt:
      "Forearm side plank from the front and the feet end, showing lying on one side propped on the forearm, lifting the hips into a straight line from head to feet and lowering to finish.",
    setup:
      "Lie on your side with your legs straight and your feet stacked. Prop yourself on your bottom forearm, elbow under your shoulder and forearm pointing forward. Rest your top hand on your hip.",
    steps: [
      "Brace your abs and lift your hips off the floor until your body is straight from head to feet.",
      "Hold with your weight on your forearm and the side of your bottom foot. Keep your hips stacked and keep breathing.",
      "Lower your hips to the floor to finish. Turn over and repeat on the other side.",
    ],
    avoid:
      "Avoid letting your hips sag or roll forward. Log seconds, not reps, and record each side. To practise, bend your knees and hold from your knees.",
    video: "kiVFaQAyZAE",
    credit: "Canadian Chiropractic Guideline Initiative · Side plank",
  },
  {
    id: "bird-dog",
    revision: "",
    illustrationAlt:
      "Bird dog from the side and a raised three-quarter angle, showing hands and knees with a flat back, reaching one arm forward and the opposite leg back in line with the back, and switching sides.",
    setup:
      "Kneel on all fours on a mat. Place your hands under your shoulders and your knees under your hips. Keep your back flat and look down at the floor.",
    steps: [
      "Brace your abs. Reach one arm straight forward as you straighten the opposite leg back, until both are level with your back.",
      "Hold briefly without letting your hips or shoulders tip.",
      "Bring your hand and knee back to the floor. Repeat with the other arm and leg.",
    ],
    avoid:
      "Avoid arching your back or lifting your leg higher than your hips. Move slowly. Each side counts as one rep.",
    video: "xEDnlOxeJH4",
    credit: "Hinge Health · Bird dog",
  },
  {
    id: "hollow-body-hold",
    revision: "",
    illustrationAlt:
      "Hollow body hold from the side and front three-quarter angle, showing lying with the knees bent, holding with the head, shoulders, arms and straight legs lifted off the floor, and lowering to finish.",
    setup:
      "Lie on your back on a mat with your knees bent and your feet flat on the floor.",
    steps: [
      "Brace your abs and press your lower back into the floor. Lift your head, shoulders and arms, and bring your knees up.",
      "Straighten your legs out at a low angle and reach your arms overhead. Only your lower back and buttocks touch the floor.",
      "Hold with your abs tight and keep breathing. Bend your knees and lower your feet to the floor to finish.",
    ],
    avoid:
      "Stop when your lower back starts to lift off the floor. Log seconds, not reps. To practise, hold with your knees bent.",
    video: "jLxtFNO0r50",
    credit: "Hinge Health · Hollow body hold",
  },
  {
    id: "mountain-climber",
    revision: "",
    illustrationAlt:
      "Mountain climber from the side and front three-quarter angle, showing the push-up position on straight arms, driving one knee toward the chest and switching legs with the hands planted.",
    setup:
      "Start in a push-up position on straight arms, hands about shoulder width apart and feet together behind you.",
    steps: [
      "Brace your abs and keep your shoulders over your hands.",
      "Drive one knee up toward your chest, then send it back as the other knee comes forward.",
      "Keep switching legs in a quick, steady rhythm for the whole set, with your hands planted.",
    ],
    avoid:
      "Avoid bouncing your hips up and down or letting your shoulders drift behind your hands. Count each knee drive as one rep. To practise, step each foot in slowly.",
    video: "ixxk9Qfn61o",
    credit: "Buff Dudes · Mountain climber",
  },
  {
    id: "prone-back-extension",
    revision: "",
    illustrationAlt:
      "Prone back extension from the side and front three-quarter angle, showing lying face down with the arms overhead, lifting the arms, chest and legs a few inches off the floor and lowering.",
    setup:
      "Lie face down on a mat with your legs straight and your arms stretched straight out in front of you, palms down.",
    steps: [
      "Lift your arms, chest and legs a few inches off the floor at the same time.",
      "Keep your arms and legs straight and your eyes on the floor. Hold for one to two seconds.",
      "Lower back to the floor under control.",
    ],
    avoid:
      "Lift only a few inches and avoid craning your neck. If your neck hurts, keep your head closer to the floor.",
    video: "J9zXkxUAfUA",
    credit: "Children's Hospital Colorado · Prone back extension",
  },
];

const revisions = new Map(guides.map((guide) => [guide.id, guide.revision]));
/**
 * Where both apps load guide pictures: Fitness's public asset bucket.
 * `apps/fitness/public/exercise-guides/manifest.json` lists every file there.
 */
export const guidePicturesUrl =
  "https://assets.bent.build/fitness/exercise-guides/";
/** Whether an exercise has an illustration sheet and thumbnail. */
export function guideIllustrated(id: string) {
  return Boolean(revisions.get(id));
}
/**
 * The URL of an exercise's illustration sheet, or undefined when it has
 * none. Each revision has its own file, so a changed sheet never reuses a
 * cached URL. Earlier builds load the PNG originals from
 * `https://fitness.bent.build/exercise-guides/`, which serves the same
 * files from the bucket.
 */
export function guideImagePath(id: string) {
  const revision = revisions.get(id);
  return revision ? `${guidePicturesUrl}${id}-${revision}.avif` : undefined;
}
/** The URL of an exercise's thumbnail, by revision like its sheet. */
export function guideThumbPath(id: string) {
  const revision = revisions.get(id);
  return revision
    ? `${guidePicturesUrl}thumbs/${id}-${revision}.avif`
    : undefined;
}
