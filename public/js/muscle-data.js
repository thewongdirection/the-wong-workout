// The muscles each exercise works, for the muscle map on the results screen.
//
// Exercise data by MoveKit (https://movekit.com), CC BY 4.0
// (https://creativecommons.org/licenses/by/4.0/). Changed: only the exercises in our
// catalogue, and only their muscles. Taken from data/exercises.json in
// https://github.com/movekit-dev/exercise-database at commit 16db35f (the Hyrox three at a7d7720).
//
// Keyed by exercise id (see catalogue.js):
//   source  the MoveKit exercise it was matched to, or two where it is one and then the other
//   main    the muscles that do most of the work
//   also    the muscles that help
//   close   true where MoveKit has no such exercise and a near relative stands in:
//           the same position held, or the same movement under another name or with another load
// These are what an exercise usually works, not something measured in the video.

export const EXERCISE_MUSCLES = Object.freeze({
  pushup: { source: 'push-up', main: ['Chest'], also: ['Shoulders', 'Triceps'] },
  kneepushup: { source: 'bodyweight-knee-push-ups', main: ['Chest'], also: ['Triceps'] },
  inclinepushup: { source: 'incline-push-up', main: ['Chest'], also: ['Triceps', 'Shoulders'] },
  declinepushup: { source: 'decline-push-up', main: ['Chest'], also: ['Triceps', 'Shoulders'] },
  diamondpushup: { source: 'diamond-push-ups', main: ['Triceps'], also: ['Chest', 'Shoulders'] },
  pikepushup: { source: 'pike-push-up', main: ['Shoulders'], also: ['Chest', 'Triceps', 'Core'] },
  benchpress: { source: 'barbell-bench-press', main: ['Chest'], also: ['Triceps', 'Shoulders'] },
  inclinebenchpress: { source: 'barbell-incline-bench-press', main: ['Chest'], also: ['Shoulders', 'Triceps'] },
  dumbbellbenchpress: { source: 'dumbbell-bench-press', main: ['Chest'], also: ['Triceps', 'Shoulders'] },
  closegripbenchpress: { source: 'barbell-close-grip-bench-press', main: ['Triceps'], also: ['Chest'] },
  dip: { source: 'parralel-bar-dips', main: ['Chest'], also: ['Triceps'] },
  benchdip: { source: 'bench-dips', main: ['Triceps'], also: [] },
  overheadpress: { source: 'barbell-overhead-press', main: ['Shoulders'], also: ['Triceps'] },
  dumbbellshoulderpress: { source: 'standing-dumbbell-overhead-press', main: ['Shoulders'], also: ['Triceps'] },
  arnoldpress: { source: 'arnold-press', main: ['Shoulders'], also: ['Triceps', 'Trapezius', 'Core'] },
  pushpress: { source: 'dumbbell-push-press', main: ['Shoulders'], also: ['Triceps'] },
  pullup: { source: 'pull-ups', main: ['Back'], also: ['Biceps', 'Trapezius'] },
  chinup: { source: 'chin-ups', main: ['Back'], also: ['Biceps'] },
  invertedrow: { source: 'inverted-row', main: ['Trapezius', 'Back'], also: ['Biceps'] },
  bentoverrow: { source: 'barbell-bent-over-row', main: ['Back'], also: ['Biceps'] },
  singlearmrow: { source: 'dumbbell-single-arm-row', main: ['Back'], also: ['Biceps'] },
  seatedcablerow: { source: 'machine-seated-cable-row', main: ['Back'], also: ['Biceps'] },
  latpulldown: { source: 'lat-pulldown', main: ['Back'], also: ['Biceps', 'Trapezius', 'Shoulders', 'Core', 'Forearms'] },
  uprightrow: { source: 'barbell-upright-row', main: ['Shoulders'], also: ['Trapezius'] },
  curl: { source: 'dumbbell-curl', main: ['Biceps'], also: ['Forearms'] },
  hammercurl: { source: 'dumbbell-hammer-curl', main: ['Biceps'], also: ['Forearms'] },
  preachercurl: { source: 'dumbbell-preacher-curl', main: ['Biceps'], also: ['Forearms'] },
  overheadtricepextension: { source: 'dumbbell-seated-overhead-tricep-extension', main: ['Triceps'], also: [] },
  triceppushdown: { source: 'cable-rope-pushdown', main: ['Triceps'], also: [] },
  skullcrusher: { source: 'barbell-skullcrusher', main: ['Triceps'], also: [] },
  tricepkickback: { source: 'dumbbell-tricep-kickback', main: ['Triceps'], also: [] },
  lateralraise: { source: 'dumbbell-lateral-raise', main: ['Shoulders'], also: [] },
  frontraise: { source: 'dumbbell-front-raise', main: ['Shoulders'], also: [] },
  reversefly: { source: 'dumbbell-rear-delt-fly', main: ['Shoulders'], also: ['Trapezius'] },
  deadhang: { source: 'dead-hang', main: ['Forearms'], also: ['Back', 'Shoulders', 'Core'] },
  squat: { source: 'barbell-squat', main: ['Quadriceps'], also: ['Glutes', 'Hamstrings'] },
  gobletsquat: { source: 'kettlebell-goblet-squat', main: ['Quadriceps'], also: ['Glutes', 'Hamstrings', 'Core', 'Calves', 'Adductors'] },
  frontsquat: { source: 'front-squat', main: ['Quadriceps'], also: ['Glutes', 'Core', 'Trapezius', 'Hamstrings', 'Adductors'] },
  boxsquat: { source: 'barbell-box-squats', main: ['Quadriceps', 'Glutes'], also: ['Hamstrings', 'Core', 'Lower Back', 'Calves'] },
  sumosquat: { source: 'dumbbell-sumo-squat', main: ['Glutes', 'Quadriceps'], also: ['Core', 'Adductors'] },
  splitsquat: { source: 'barbell-split-squat', main: ['Glutes', 'Quadriceps'], also: ['Hamstrings'] },
  bulgariansplitsquat: { source: 'bulgarian-split-squat', main: ['Glutes', 'Quadriceps'], also: ['Hamstrings'] },
  forwardlunge: { source: 'forward-lunge', main: ['Glutes', 'Quadriceps'], also: ['Hamstrings'] },
  reverselunge: { source: 'bodyweight-reverse-lunge', main: ['Glutes', 'Quadriceps'], also: ['Hamstrings', 'Calves', 'Core'] },
  stepup: { source: 'step-up', main: ['Quadriceps', 'Glutes'], also: ['Hamstrings', 'Calves'] },
  pistolsquat: { source: 'pistol-squat', main: ['Quadriceps', 'Glutes'], also: ['Hamstrings', 'Adductors', 'Calves', 'Core'] },
  legpress: { source: 'machine-leg-press', main: ['Glutes', 'Quadriceps'], also: [] },
  hacksquat: { source: 'machine-hack-squat', main: ['Quadriceps'], also: ['Glutes', 'Hamstrings', 'Calves', 'Core', 'Adductors'] },
  legextension: { source: 'machine-leg-extension', main: ['Quadriceps'], also: [] },
  deadlift: { source: 'barbell-deadlift', main: ['Glutes', 'Hamstrings', 'Lower Back'], also: ['Quadriceps', 'Trapezius', 'Forearms', 'Core'] },
  romaniandeadlift: { source: 'barbell-romanian-deadlift', main: ['Hamstrings', 'Glutes'], also: ['Core', 'Back', 'Lower Back', 'Trapezius', 'Forearms'] },
  sumodeadlift: { source: 'sumo-deadlift', main: ['Glutes', 'Quadriceps', 'Adductors'], also: ['Hamstrings', 'Lower Back', 'Trapezius'] },
  trapbardeadlift: { source: 'trap-bar-deadlift', main: ['Hamstrings', 'Glutes', 'Quadriceps'], also: ['Back', 'Trapezius', 'Core', 'Forearms'] },
  goodmorning: { source: 'good-mornings', main: ['Glutes', 'Hamstrings'], also: ['Core', 'Lower Back'] },
  pullthrough: { source: 'cable-pull-through', main: ['Glutes', 'Hamstrings'], also: ['Core', 'Lower Back'] },
  kettlebellswing: { source: 'kettlebell-swing', main: ['Glutes', 'Hamstrings'], also: ['Core'] },
  hipthrust: { source: 'barbell-hip-thrust', main: ['Glutes'], also: ['Hamstrings', 'Core'] },
  glutebridge: { source: 'glute-bridge', main: ['Glutes'], also: ['Hamstrings', 'Core'] },
  backextension: { source: 'back-extension', main: ['Lower Back'], also: ['Glutes', 'Hamstrings'] },
  donkeykick: { source: 'quadruped-bent-knee-hip-extension', main: ['Glutes'], also: ['Hamstrings', 'Core', 'Lower Back'] },
  hipabduction: { source: 'bodyweight-hip-abduction', main: ['Glutes'], also: [] },
  lyinglegcurl: { source: 'lying-leg-curl', main: ['Hamstrings'], also: ['Calves', 'Glutes'] },
  seatedlegcurl: { source: 'seated-leg-curl', main: ['Hamstrings'], also: ['Calves'] },
  calfraise: { source: 'single-leg-standing-calf-raise', main: ['Calves'], also: [] },
  wallsit: { source: 'wall-sit', main: ['Quadriceps'], also: [] },
  squathold: { source: 'bodyweight-squat', main: ['Glutes', 'Quadriceps'], also: [], close: true },
  glutebridgehold: { source: 'glute-bridge', main: ['Glutes'], also: ['Hamstrings', 'Core'], close: true },
  situp: { source: 'sit-up', main: ['Core'], also: ['Quadriceps'] },
  crunch: { source: 'crunches', main: ['Core'], also: [] },
  lyinglegraise: { source: 'lying-straight-leg-raise', main: ['Core'], also: ['Quadriceps', 'Adductors'] },
  vup: { source: 'v-up', main: ['Core'], also: ['Quadriceps'] },
  mountainclimber: { source: 'mountain-climber', main: ['Core'], also: [] },
  hangingkneeraise: { source: 'hanging-knee-raises', main: ['Core'], also: [] },
  hanginglegraise: { source: 'hanging-leg-raise', main: ['Core'], also: ['Forearms'] },
  toestobar: { source: 'toes-to-bar', main: ['Core'], also: ['Back', 'Forearms', 'Shoulders', 'Quadriceps'] },
  plank: { source: 'front-plank', main: ['Core'], also: ['Shoulders', 'Glutes', 'Quadriceps'] },
  highplank: { source: 'hand-plank', main: ['Core'], also: ['Shoulders', 'Glutes'] },
  sideplank: { source: 'elbow-side-plank', main: ['Core'], also: [] },
  hollowhold: { source: 'hollow-body-hold', main: ['Core'], also: ['Quadriceps', 'Glutes', 'Lower Back', 'Shoulders'] },
  burpee: { source: 'burpee', main: ['Core', 'Chest'], also: ['Quadriceps'] },
  thruster: { source: 'barbell-thruster', main: ['Glutes', 'Shoulders', 'Quadriceps'], also: ['Triceps'] },
  squatjump: { source: 'jump-squats', main: ['Glutes', 'Quadriceps'], also: ['Hamstrings'] },
  jumpingjack: { source: 'jumping-jack', main: ['Quadriceps', 'Shoulders'], also: ['Glutes', 'Calves', 'Core', 'Adductors'] },
  highknees: { source: 'high-knees-running', main: ['Quadriceps', 'Calves'], also: ['Glutes', 'Hamstrings', 'Core'] },
  wallball: { source: 'wall-ball', main: ['Quadriceps', 'Glutes', 'Shoulders'], also: ['Hamstrings', 'Core', 'Triceps', 'Calves'] },
  sandbaglunge: { source: 'barbell-walking-lunge', main: ['Quadriceps'], also: ['Glutes', 'Hamstrings', 'Core', 'Calves'], close: true },
  burpeebroadjump: { source: ['burpee', 'broad-jump'], main: ['Core', 'Chest', 'Quadriceps'], also: ['Glutes', 'Hamstrings', 'Calves'] },
  teaser: { source: 'teaser', main: ['Core'], also: ['Quadriceps', 'Adductors', 'Lower Back'] },
  deadbug: { source: 'dead-bug', main: ['Core'], also: [] },
  shoulderbridge: { source: 'glute-bridge', main: ['Glutes'], also: ['Hamstrings', 'Core'], close: true },
  singlelegbridge: { source: 'single-leg-glute-bridge', main: ['Glutes'], also: ['Hamstrings', 'Core'] },
  sidelyingleglift: { source: 'bodyweight-hip-abduction', main: ['Glutes'], also: [], close: true },
  birddog: { source: 'bird-dog', main: ['Core', 'Lower Back'], also: ['Glutes', 'Shoulders'] },
  teaserhold: { source: 'teaser', main: ['Core'], also: ['Quadriceps', 'Adductors', 'Lower Back'], close: true },
  legpullfront: { source: 'hand-plank', main: ['Core'], also: ['Shoulders', 'Glutes'], close: true },
});

/** Catalogue exercises with no counterpart in MoveKit's data. They show no map rather than a guess. */
export const NO_MUSCLE_DATA = Object.freeze(['boathold', 'rollup', 'singlelegstretch', 'doublelegstretch', 'scissors', 'swan', 'hundred']);

/** What an exercise works, or null when we have no data for it. */
export function musclesFor(id) {
  return Object.hasOwn(EXERCISE_MUSCLES, id) ? EXERCISE_MUSCLES[id] : null;
}
