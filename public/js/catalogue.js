// The exercise catalogue: pure data. exercises.js turns each entry into a full
// definition by combining it with its movement pattern, and menu.js lists them.
//
// To add an exercise, add an entry to its group:
//   id        stable, lowercase letters only (it is saved in preferences and sent to the coach)
//   name      as shown in the menu
//   pattern   a pattern from patterns/ (reps, or timed holds in patterns/holds.js)
//   setup     one line on how to film it
//   options   optional: overrides of the pattern's defaults (thresholds and variants)
//   aliases   optional: other names to find it by
//   equipment optional: what it needs beyond the body
//   lying     optional: done lying down, which the pose model finds harder
//   phases    optional: what the effort and the return look like; ['up', 'down'] unless given
//   alternating  optional: left and right take turns, and one rep is a full left-right cycle
//   notJudged optional: what a viewer might expect to be graded but the camera can't tell, to follow "Not judged: "
//   maturity  'beta' unless given: thresholds reasoned from biomechanics, not yet tuned
//             on real footage. 'calibrated' marks the original four.
// Areas and groups can have `keywords`: other words that find everything in them.
// Groups appear in the menu in this order. A group holds either rep exercises or holds.

const NEAR_LEG = 'Film from the side with your working leg nearest the camera, feet to head in frame.';
const NEAR_ARM = 'Film from the side with your working arm nearest the camera, from hip to hands.';
const PUSHUP_SIDE = 'Film from the side at floor level, with your head and feet in frame.';
const SQUAT_SIDE = 'Film from the side at hip height, with your whole body in frame.';
const HINGE_SIDE = 'Film from the side at hip height, with your whole body in frame; keep plates or the rack from hiding your hips and knees.';
const BENCH_SIDE = 'Film from the side at bench height, with your near arm clear of the rack and plates.';
const PRESS_SIDE = 'Film from the side with space above your head, from hips to fully raised hands.';
const HANG_FRONT = 'Film straight from the front or back, with the bar and your feet in frame.';
const HANG_SIDE = 'Film from the side, with the bar and your feet in frame.';
const FLOOR_SIDE = 'Film from the side, just above floor level, with your whole body in frame.';
const ARMS_FRONT = 'Film straight from the front, with space on both sides for your arms.';
const TRAVEL_SIDE = 'Film from the side at hip height, moving across the picture. Stand far enough back to keep your whole body in frame for at least 3 reps, and keep the phone still.';
const NEAR_CYCLE = 'Reps are counted on the leg nearest the camera.';

export const CATALOGUE = [
  { id: 'upper', name: 'Upper body', groups: [
    { id: 'push', name: 'Push', keywords: ['chest'], exercises: [
      { id: 'pushup', name: 'Push-up', pattern: 'pushup', maturity: 'calibrated', aliases: ['press-up'], setup: PUSHUP_SIDE },
      { id: 'kneepushup', name: 'Knee push-up', pattern: 'pushup', options: { bodyEnd: 'knee', sag: 0.08, pike: 0.1 }, aliases: ['kneeling press-up', 'modified push-up'], setup: 'Film from the side at floor level, with your head and knees in frame.' },
      { id: 'inclinepushup', name: 'Incline push-up', pattern: 'pushup', equipment: 'bench', aliases: ['incline press-up', 'wall push-up'], setup: 'Film from the side at chest height, with your head, hands and feet in frame.' },
      { id: 'declinepushup', name: 'Decline push-up', pattern: 'pushup', equipment: 'bench', aliases: ['decline press-up', 'feet-elevated push-up'], setup: PUSHUP_SIDE },
      { id: 'diamondpushup', name: 'Diamond push-up', pattern: 'pushup', aliases: ['diamond press-up', 'close-grip push-up', 'triangle push-up'], setup: PUSHUP_SIDE },
      { id: 'pikepushup', name: 'Pike push-up', pattern: 'pikePushup', aliases: ['pike press-up'], setup: 'Film from the side at floor level, with your hips and hands in frame.' },
      { id: 'benchpress', name: 'Bench press', pattern: 'benchPress', equipment: 'barbell', aliases: ['barbell bench press', 'flat bench', 'chest press'], setup: BENCH_SIDE },
      { id: 'inclinebenchpress', name: 'Incline bench press', pattern: 'benchPress', equipment: 'barbell', aliases: ['incline press'], setup: BENCH_SIDE },
      { id: 'dumbbellbenchpress', name: 'Dumbbell bench press', pattern: 'benchPress', equipment: 'dumbbells', aliases: ['db bench press', 'dumbbell chest press'], setup: BENCH_SIDE },
      { id: 'closegripbenchpress', name: 'Close-grip bench press', pattern: 'benchPress', equipment: 'barbell', aliases: ['cgbp', 'narrow-grip bench press'], setup: BENCH_SIDE },
      { id: 'dip', name: 'Dip', pattern: 'dip', equipment: 'dip bars', aliases: ['parallel bar dip', 'chest dip', 'tricep dip'], setup: 'Film from the side at chest height, from your head to your knees.' },
      { id: 'benchdip', name: 'Bench dip', pattern: 'dip', equipment: 'bench', aliases: ['chair dip', 'tricep bench dip'], setup: 'Film from the side at bench height, with your near arm clear of the bench.' },
      { id: 'overheadpress', name: 'Overhead press', pattern: 'overheadPress', equipment: 'barbell', aliases: ['OHP', 'military press', 'shoulder press', 'strict press'], setup: PRESS_SIDE },
      { id: 'dumbbellshoulderpress', name: 'Dumbbell shoulder press', pattern: 'overheadPress', equipment: 'dumbbells', aliases: ['db shoulder press', 'seated shoulder press'], setup: PRESS_SIDE },
      { id: 'arnoldpress', name: 'Arnold press', pattern: 'overheadPress', equipment: 'dumbbells', setup: PRESS_SIDE },
      { id: 'pushpress', name: 'Push press', pattern: 'overheadPress', options: { lowerSec: 0.6 }, equipment: 'barbell', setup: PRESS_SIDE },
    ] },
    { id: 'pull', name: 'Pull', keywords: ['back', 'lats'], exercises: [
      { id: 'pullup', name: 'Pull-up', pattern: 'pullup', maturity: 'calibrated', equipment: 'pull-up bar', setup: HANG_FRONT },
      { id: 'chinup', name: 'Chin-up', pattern: 'pullup', equipment: 'pull-up bar', aliases: ['underhand pull-up'], setup: HANG_FRONT },
      { id: 'invertedrow', name: 'Inverted row', pattern: 'invertedRow', equipment: 'bar', aliases: ['australian pull-up', 'bodyweight row', 'TRX row'], setup: 'Film from the side at bar height, with your hands and feet in frame.' },
      { id: 'bentoverrow', name: 'Bent-over row', pattern: 'row', equipment: 'barbell', aliases: ['barbell row', 'BOR', 'pendlay row', 't-bar row'], setup: 'Film from the side, with your hips, shoulders and hands in frame.' },
      { id: 'singlearmrow', name: 'Single-arm dumbbell row', pattern: 'row', equipment: 'dumbbell', aliases: ['one-arm row', 'dumbbell row', 'db row'], setup: NEAR_ARM },
      { id: 'seatedcablerow', name: 'Seated cable row', pattern: 'row', phases: ['in', 'out'], equipment: 'cable machine', aliases: ['cable row', 'low row'], setup: 'Film from the side, with your hips, shoulders and hands in frame.' },
      { id: 'latpulldown', name: 'Lat pulldown', pattern: 'pulldown', phases: ['down', 'up'], equipment: 'cable machine', aliases: ['pulldown', 'lat pull'], setup: 'Film straight from behind or in front, with your head and the bar in frame.' },
      { id: 'uprightrow', name: 'Upright row', pattern: 'lateralRaise', options: { height: 70 }, equipment: 'barbell or dumbbells', setup: 'Film straight from the front, from your hips to above your head.' },
    ] },
    { id: 'arms', name: 'Arms', keywords: ['biceps', 'triceps'], exercises: [
      { id: 'curl', name: 'Bicep curl', pattern: 'curl', maturity: 'calibrated', equipment: 'dumbbells or barbell', aliases: ['dumbbell curl', 'barbell curl', 'cable curl', 'biceps curl'], setup: 'Film from the side, with your working arm closest to the camera.' },
      { id: 'hammercurl', name: 'Hammer curl', pattern: 'curl', equipment: 'dumbbells', aliases: ['neutral-grip curl'], setup: NEAR_ARM },
      { id: 'preachercurl', name: 'Preacher curl', pattern: 'curl', options: { extension: 145 }, equipment: 'preacher bench', aliases: ['scott curl'], setup: 'Film from the side at bench height, with your near arm and hip in frame.' },
      { id: 'overheadtricepextension', name: 'Overhead tricep extension', pattern: 'elbowExtension', options: { bend: 85 }, equipment: 'dumbbell or cable', aliases: ['overhead extension', 'french press', 'triceps extension'], setup: PRESS_SIDE },
      { id: 'triceppushdown', name: 'Tricep pushdown', pattern: 'elbowExtension', phases: ['down', 'up'], options: { arm: 'down', startsFlexed: true, bend: 95 }, equipment: 'cable machine', aliases: ['rope pushdown', 'cable pushdown', 'triceps pressdown'], setup: NEAR_ARM },
      { id: 'skullcrusher', name: 'Skull crusher', pattern: 'elbowExtension', equipment: 'barbell or dumbbells', aliases: ['skullcrusher', 'lying tricep extension'], setup: BENCH_SIDE },
      { id: 'tricepkickback', name: 'Tricep kickback', pattern: 'elbowExtension', phases: ['out', 'in'], options: { arm: 'down', startsFlexed: true, bend: 105 }, equipment: 'dumbbells', aliases: ['triceps kickback'], setup: NEAR_ARM },
    ] },
    { id: 'shoulders', name: 'Shoulders', exercises: [
      { id: 'lateralraise', name: 'Lateral raise', pattern: 'lateralRaise', equipment: 'dumbbells', aliases: ['side raise', 'lat raise', 'side lateral raise'], setup: ARMS_FRONT },
      { id: 'frontraise', name: 'Front raise', pattern: 'frontRaise', equipment: 'dumbbells', setup: 'Film from the side with your working arm nearest the camera, from hips to head.' },
      { id: 'reversefly', name: 'Reverse fly', pattern: 'lateralRaise', options: { height: 65, heightCue: 'Open your arms wide until they are nearly level with your back.' }, equipment: 'dumbbells', aliases: ['rear delt fly', 'reverse flye', 'bent-over lateral raise'], setup: 'Hinge forward facing the camera and film straight from the front, with space on both sides for your arms.' },
    ] },
    { id: 'upperholds', name: 'Holds', exercises: [
      { id: 'deadhang', name: 'Dead hang', pattern: 'hangHold', equipment: 'pull-up bar', aliases: ['bar hang', 'passive hang'], setup: `${HANG_SIDE} Trim the video to start once your feet are off the floor.` },
    ] },
  ] },
  { id: 'lower', name: 'Lower body', keywords: ['legs'], groups: [
    { id: 'squatlunge', name: 'Squat & lunge', exercises: [
      { id: 'squat', name: 'Squat', pattern: 'squat', maturity: 'calibrated', aliases: ['back squat', 'air squat', 'bodyweight squat', 'barbell squat'], setup: SQUAT_SIDE },
      { id: 'gobletsquat', name: 'Goblet squat', pattern: 'squat', options: { lean: 45 }, equipment: 'dumbbell or kettlebell', setup: SQUAT_SIDE },
      { id: 'frontsquat', name: 'Front squat', pattern: 'squat', options: { lean: 40 }, equipment: 'barbell', setup: SQUAT_SIDE },
      { id: 'boxsquat', name: 'Box squat', pattern: 'squat', options: { depth: 100, lean: 55 }, equipment: 'box', aliases: ['chair squat', 'sit to stand'], setup: SQUAT_SIDE },
      { id: 'sumosquat', name: 'Sumo squat', pattern: 'sumoSquat', aliases: ['wide-stance squat', 'plie squat'], setup: 'Film straight from the front at knee height, with both feet and hips in frame.' },
      { id: 'splitsquat', name: 'Split squat', pattern: 'lunge', aliases: ['static lunge'], setup: 'Film from the side with your front leg nearest the camera and your whole body in frame.' },
      { id: 'bulgariansplitsquat', name: 'Bulgarian split squat', pattern: 'lunge', options: { lean: 40 }, equipment: 'bench', aliases: ['rear-foot-elevated split squat', 'RFESS', 'BSS'], setup: 'Film from the side with your front leg nearest the camera and your whole body in frame.' },
      { id: 'forwardlunge', name: 'Forward lunge', pattern: 'lunge', aliases: ['front lunge', 'lunge'], setup: 'Film from the side with your stepping leg nearest the camera; do one leg per video.' },
      { id: 'reverselunge', name: 'Reverse lunge', pattern: 'lunge', aliases: ['backward lunge', 'step-back lunge'], setup: 'Film from the side with your front (standing) leg nearest the camera; do one leg per video.' },
      { id: 'stepup', name: 'Step-up', pattern: 'stepUp', equipment: 'box', aliases: ['box step-up'], setup: 'Film from the side with your working leg nearest the camera, and keep that foot on the step for the whole set.' },
      { id: 'pistolsquat', name: 'Pistol squat', pattern: 'squat', options: { lean: 60 }, aliases: ['single-leg squat', 'one-leg squat'], setup: NEAR_LEG },
      { id: 'legpress', name: 'Leg press', pattern: 'legPress', phases: ['out', 'in'], equipment: 'machine', setup: 'Film from the side, with your near hip, knee and foot clear of the machine frame.' },
      { id: 'hacksquat', name: 'Hack squat', pattern: 'legPress', options: { depth: 95 }, equipment: 'machine', aliases: ['machine squat'], setup: 'Film from the side, with your near hip, knee and foot clear of the machine frame.' },
      { id: 'legextension', name: 'Leg extension', pattern: 'legExtension', equipment: 'machine', aliases: ['knee extension', 'quad extension'], setup: 'Film from the side, with your near hip, knee and foot clear of the machine frame.' },
    ] },
    { id: 'hinge', name: 'Hinge, glutes & hamstrings', keywords: ['glutes', 'hamstrings'], exercises: [
      { id: 'deadlift', name: 'Deadlift', pattern: 'floorPull', equipment: 'barbell', aliases: ['conventional deadlift'], setup: HINGE_SIDE },
      { id: 'romaniandeadlift', name: 'Romanian deadlift', pattern: 'hinge', equipment: 'barbell or dumbbells', aliases: ['RDL', 'stiff-leg deadlift', 'straight-leg deadlift'], setup: HINGE_SIDE },
      { id: 'sumodeadlift', name: 'Sumo deadlift', pattern: 'floorPull', options: { lean: 70 }, equipment: 'barbell', setup: HINGE_SIDE },
      { id: 'trapbardeadlift', name: 'Trap-bar deadlift', pattern: 'floorPull', options: { lean: 70 }, equipment: 'trap bar', aliases: ['hex-bar deadlift'], setup: HINGE_SIDE },
      { id: 'goodmorning', name: 'Good morning', pattern: 'hinge', options: { depth: 115 }, equipment: 'barbell', setup: HINGE_SIDE },
      { id: 'pullthrough', name: 'Cable pull-through', pattern: 'hinge', equipment: 'cable machine', setup: HINGE_SIDE },
      { id: 'kettlebellswing', name: 'Kettlebell swing', pattern: 'swing', equipment: 'kettlebell', aliases: ['KB swing', 'russian swing'], setup: HINGE_SIDE },
      { id: 'hipthrust', name: 'Hip thrust', pattern: 'hipExtension', equipment: 'bench', aliases: ['barbell hip thrust'], setup: 'Film from the side at bench height, with your shoulders, hips and knees clear of the plates.' },
      { id: 'glutebridge', name: 'Glute bridge', pattern: 'hipExtension', options: { stretch: 135, extension: 165, count: { extended: 155, flexed: 145 } }, lying: true, aliases: ['bridge', 'hip bridge'], setup: FLOOR_SIDE },
      { id: 'backextension', name: 'Back extension', pattern: 'hipExtension', options: { startsFlexed: false }, equipment: 'back extension bench', aliases: ['hyperextension', '45-degree back extension'], setup: 'Film from the side, with your shoulders, hips and knees in frame.' },
      { id: 'donkeykick', name: 'Donkey kick', pattern: 'legReach', aliases: ['glute kickback', 'quadruped hip extension'], setup: 'On hands and knees, film from the side with your working leg nearest the camera.' },
      { id: 'hipabduction', name: 'Standing hip abduction', pattern: 'legAbduction', aliases: ['standing side leg raise', 'standing leg lift'], setup: 'Film straight from the front, with your hips and both feet in frame.' },
      { id: 'lyinglegcurl', name: 'Lying leg curl', pattern: 'legCurl', equipment: 'machine', aliases: ['hamstring curl', 'prone leg curl'], setup: 'Film from the side at bench height, with your near hip, knee and foot in frame.' },
      { id: 'seatedlegcurl', name: 'Seated leg curl', pattern: 'legCurl', phases: ['down', 'up'], options: { squeeze: 95 }, equipment: 'machine', aliases: ['seated hamstring curl'], setup: 'Film from the side, with your near hip, knee and foot clear of the machine frame.' },
    ] },
    { id: 'calves', name: 'Calves', exercises: [
      { id: 'calfraise', name: 'Standing calf raise', pattern: 'calfRaise', aliases: ['heel raise', 'single-leg calf raise'], setup: 'Film from the side near floor level and close enough to see your whole foot, ankle and knee clearly.' },
    ] },
    { id: 'lowerholds', name: 'Holds', exercises: [
      { id: 'wallsit', name: 'Wall sit', pattern: 'seatedHold', aliases: ['wall squat', 'chair hold'], setup: SQUAT_SIDE },
      { id: 'squathold', name: 'Squat hold', pattern: 'seatedHold', options: { kneeMin: 50, kneeMax: 100, torso: 45, torsoCue: 'Lift your chest and keep your back long.' }, aliases: ['isometric squat', 'deep squat hold'], setup: SQUAT_SIDE },
      { id: 'glutebridgehold', name: 'Glute bridge hold', pattern: 'bridgeHold', lying: true, aliases: ['bridge hold', 'isometric glute bridge'], setup: FLOOR_SIDE },
    ] },
  ] },
  { id: 'core', name: 'Core', keywords: ['abs'], groups: [
    { id: 'floor', name: 'Floor', exercises: [
      { id: 'situp', name: 'Sit-up', pattern: 'trunkRaise', lying: true, setup: FLOOR_SIDE },
      { id: 'crunch', name: 'Crunch', pattern: 'trunkRaise', options: { height: 18, flat: 8, count: { extended: 14, flexed: 10 }, heightCue: 'Curl your shoulder blades clear of the floor.' }, lying: true, aliases: ['ab crunch', 'curl-up'], setup: 'Film from the side with the camera level and at floor height, with your knees, hips and shoulders in frame.' },
      { id: 'lyinglegraise', name: 'Lying leg raise', pattern: 'legRaise', lying: true, aliases: ['leg lift', 'double leg lift'], setup: FLOOR_SIDE },
      { id: 'vup', name: 'V-up', pattern: 'vUp', lying: true, aliases: ['jackknife', 'v sit-up'], setup: FLOOR_SIDE },
      { id: 'mountainclimber', name: 'Mountain climber', pattern: 'mountainClimber', phases: ['in', 'out'], alternating: true, setup: `${PUSHUP_SIDE} ${NEAR_CYCLE}` },
    ] },
    { id: 'hanging', name: 'Hanging', exercises: [
      { id: 'hangingkneeraise', name: 'Hanging knee raise', pattern: 'hangingRaise', options: { straightLegs: false, heightCue: 'Raise your knees above hip height.' }, equipment: 'pull-up bar', aliases: ['captain’s chair knee raise'], setup: HANG_SIDE },
      { id: 'hanginglegraise', name: 'Hanging leg raise', pattern: 'hangingRaise', equipment: 'pull-up bar', setup: HANG_SIDE },
      { id: 'toestobar', name: 'Toes-to-bar', pattern: 'hangingRaise', options: { height: 70, swing: 45, heightCue: 'Lift your feet all the way up to the bar.' }, equipment: 'pull-up bar', aliases: ['T2B', 'TTB'], setup: HANG_SIDE },
    ] },
    { id: 'coreholds', name: 'Holds', exercises: [
      { id: 'plank', name: 'Plank', pattern: 'plank', aliases: ['forearm plank', 'elbow plank', 'front plank'], setup: PUSHUP_SIDE },
      { id: 'highplank', name: 'High plank', pattern: 'plank', aliases: ['straight-arm plank', 'push-up hold'], setup: PUSHUP_SIDE },
      { id: 'sideplank', name: 'Side plank', pattern: 'sidePlank', aliases: ['side bridge', 'side bend hold'], setup: 'Film straight from the front at floor level, with your chest facing the camera and your head and feet in frame.' },
      { id: 'hollowhold', name: 'Hollow hold', pattern: 'liftedHold', lying: true, aliases: ['hollow body hold', 'dish hold'], setup: FLOOR_SIDE },
      { id: 'boathold', name: 'Boat hold', pattern: 'liftedHold', options: { legs: [15, 65], torso: [35, 80], knee: 140, legsCue: 'Lift your feet higher and keep them there.' }, aliases: ['boat pose', 'V-sit', 'navasana'], setup: FLOOR_SIDE },
    ] },
  ] },
  { id: 'full', name: 'Full body', groups: [
    { id: 'conditioning', name: 'Conditioning', exercises: [
      { id: 'burpee', name: 'Burpee', pattern: 'burpee', setup: 'Film from the side at hip height, far enough back to fit you standing and lying long.' },
      { id: 'thruster', name: 'Thruster', pattern: 'thruster', equipment: 'barbell or dumbbells', aliases: ['squat to press'], setup: 'Film from the side with your whole body in frame and space above your head.' },
      { id: 'squatjump', name: 'Squat jump', pattern: 'jumpSquat', aliases: ['jump squat'], setup: 'Film from the side at hip height, with your feet in frame and space above your head.' },
      { id: 'jumpingjack', name: 'Jumping jack', pattern: 'jumpingJack', aliases: ['star jump'], setup: 'Film straight from the front, with your feet and fully raised hands in frame.' },
      { id: 'highknees', name: 'High knees', pattern: 'highKnees', alternating: true, aliases: ['running in place'], setup: `${SQUAT_SIDE} ${NEAR_CYCLE}` },
    ] },
    { id: 'hyrox', name: 'Hyrox', exercises: [
      { id: 'wallball', name: 'Wall ball', pattern: 'wallBall', equipment: 'wall ball', aliases: ['wall ball shot', 'wall ball throw'], setup: 'Start with the ball in your hands. Film from the side with your whole body in frame and space above your raised hands.', notJudged: 'whether the ball hits the target, or whether you throw with both hands' },
      { id: 'sandbaglunge', name: 'Sandbag lunge', pattern: 'walkingLunge', equipment: 'sandbag', aliases: ['walking lunge', 'sandbag walking lunge'], setup: TRAVEL_SIDE, notJudged: 'whether the bag stays on both shoulders, whether you change legs, extra steps, or a knee that stops just short of the floor' },
      { id: 'burpeebroadjump', name: 'Burpee broad jump', pattern: 'burpeeBroadJump', aliases: ['BBJ', 'broad jump burpee'], setup: `${TRAVEL_SIDE} End the clip on your last landing.`, notJudged: 'a chest that stops just short of the floor, where you put your hands, or feet that pass your fingertips' },
    ] },
  ] },
  { id: 'pilates', name: 'Pilates', groups: [
    { id: 'matcore', name: 'Core & flexion', keywords: ['abs'], exercises: [
      { id: 'rollup', name: 'Roll-up', pattern: 'rollUp', lying: true, setup: FLOOR_SIDE },
      { id: 'singlelegstretch', name: 'Single leg stretch', pattern: 'matLegs', phases: ['in', 'out'], alternating: true, lying: true, aliases: ['single-leg pull'], setup: `${FLOOR_SIDE} ${NEAR_CYCLE}` },
      { id: 'doublelegstretch', name: 'Double leg stretch', pattern: 'matLegs', phases: ['in', 'out'], options: { heightCue: 'Draw both knees closer to your chest.' }, lying: true, setup: FLOOR_SIDE },
      { id: 'scissors', name: 'Single straight-leg stretch', pattern: 'matLegs', options: { straightLegs: true, heightCue: 'Bring your top leg closer to vertical.' }, alternating: true, lying: true, aliases: ['scissors', 'scissor kicks'], setup: `${FLOOR_SIDE} ${NEAR_CYCLE}` },
      { id: 'teaser', name: 'Teaser', pattern: 'vUp', options: { fold: 100, lowerSec: 1 }, lying: true, setup: FLOOR_SIDE },
      { id: 'deadbug', name: 'Dead bug', pattern: 'legReach', phases: ['out', 'in'], alternating: true, lying: true, setup: `${FLOOR_SIDE} ${NEAR_CYCLE}` },
    ] },
    { id: 'mathips', name: 'Hips & legs', exercises: [
      { id: 'shoulderbridge', name: 'Shoulder bridge', pattern: 'hipExtension', options: { stretch: 135, extension: 165, lowerSec: 1, count: { extended: 155, flexed: 145 } }, lying: true, aliases: ['pilates bridge', 'pelvic curl'], setup: FLOOR_SIDE },
      { id: 'singlelegbridge', name: 'Single-leg bridge', pattern: 'hipExtension', options: { stretch: 135, extension: 160, lowerSec: 1, count: { extended: 153, flexed: 145 } }, lying: true, aliases: ['one-leg bridge', 'single-leg glute bridge'], setup: `${FLOOR_SIDE} Keep your supporting leg nearest the camera.` },
      { id: 'sidelyingleglift', name: 'Side-lying leg lift', pattern: 'legAbduction', lying: true, aliases: ['side leg raise', 'side-lying hip abduction'], setup: 'Lie on your side facing the camera and film straight on at floor level, with your hips and both feet in frame.' },
    ] },
    { id: 'matback', name: 'Back extension', exercises: [
      { id: 'swan', name: 'Swan', pattern: 'trunkRaise', options: { height: 22, flat: 10, count: { extended: 17, flexed: 12 }, heightCue: 'Reach the crown of your head forward and lift your chest a little higher.' }, lying: true, aliases: ['prone back extension', 'swan dive prep', 'cobra'], setup: 'Lie face down and film from the side at floor level, with your knees, hips and shoulders in frame.' },
      { id: 'birddog', name: 'Bird dog', pattern: 'legReach', phases: ['out', 'in'], alternating: true, aliases: ['quadruped reach'], setup: `On hands and knees, film from the side with your whole body in frame. ${NEAR_CYCLE}` },
    ] },
    { id: 'matholds', name: 'Holds', exercises: [
      { id: 'hundred', name: 'The hundred', pattern: 'liftedHold', options: { legs: [15, 70], torso: [12, 45] }, lying: true, aliases: ['100s', 'hundreds', 'pilates hundred'], setup: FLOOR_SIDE },
      { id: 'teaserhold', name: 'Teaser hold', pattern: 'liftedHold', options: { legs: [30, 65], torso: [35, 75], legsCue: 'Float your legs higher, to about 45°.' }, setup: FLOOR_SIDE },
      { id: 'legpullfront', name: 'Leg pull front', pattern: 'plank', aliases: ['pilates plank', 'front support'], setup: `${PUSHUP_SIDE} Keep both feet down.` },
    ] },
  ] },
];
