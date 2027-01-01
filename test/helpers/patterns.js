// Synthetic poses for every movement pattern, and the table of clean and faulty
// sets that the catalogue tests run. Built on the same frame format as synthetic.js.

import * as S from './synthetic.js';

/** Point `len` from `from`, `deg` clockwise from straight up (90 = screen-right, 180 = down). */
const go = (from, deg, len) => {
  const a = (deg * Math.PI) / 180;
  return { x: from.x + len * Math.sin(a), y: from.y - len * Math.cos(a) };
};
/** Direction from→to, clockwise from straight up. */
const lineAngle = (from, to) => (Math.atan2(to.x - from.x, from.y - to.y) * 180) / Math.PI;
const between = (a, b, f) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
const shift = (points, dx, dy) => Object.fromEntries(Object.entries(points).map(([k, p]) => [k, { x: p.x + dx, y: p.y + dy }]));
const named = (side, points) => Object.fromEntries(Object.entries(points).map(([k, p]) => [side + k[0].toUpperCase() + k.slice(1), p]));

const sideView = (points) => S.landmarks(named('left', points));
const frontView = ({ L, R }) => S.landmarks({ ...named('left', L), ...named('right', R) });
const mirrored = (points) => Object.fromEntries(Object.entries(points).map(([k, p]) => [k, { x: 1 - p.x, y: p.y }]));

/** Leg from a hip along `deg`, bent at the knee to `knee` degrees while the hip–ankle line keeps its direction. */
function leg(hip, deg, knee = 175, len = 0.4) {
  const ankle = go(hip, deg, len);
  const bow = (len / 2) / Math.tan(((knee / 2) * Math.PI) / 180);
  return { hip, knee: go(between(hip, ankle, 0.5), deg - 90, bow), ankle };
}

/** Standing side view with the knee bent to `knee`, facing screen-right. */
function stand({ knee, lean = 5, shin = (180 - knee) * 0.3 }) {
  const ankle = { x: 0.5, y: 0.92 };
  const kneeAt = go(ankle, shin, 0.2);
  const hip = go(kneeAt, shin - (180 - knee), 0.2);
  return { ankle, toe: { x: 0.58, y: 0.95 }, knee: kneeAt, hip, shoulder: go(hip, lean, 0.28) };
}

/** Body straight from shoulder to ankle, propped on an arm bent to `elbow`; `sag` > 0 drops the hips. */
function prone({ elbow, sag = 0 }) {
  const shoulder = { x: 0.3, y: 0.55 };
  const ankle = { x: 0.85, y: 0.6 };
  const elbowAt = { x: 0.32, y: 0.66 };
  const hip = { x: 0.5475, y: 0.5725 + sag * 0.55 };
  return { shoulder, elbow: elbowAt, wrist: S.rotateFrom(elbowAt, shoulder, elbow, 0.12), hip, knee: between(hip, ankle, 0.5), ankle };
}

/** Hip hinge: hip fixed, thigh pointing along `thigh`, torso folded to the hip angle. */
function hinged({ hip: angle, thigh = 175, knee = 160 }) {
  const hip = { x: 0.45, y: 0.55 };
  const kneeAt = go(hip, thigh, 0.2);
  return { hip, knee: kneeAt, ankle: go(kneeAt, thigh + (180 - knee), 0.2), shoulder: go(hip, thigh - angle, 0.28) };
}

/** Lying on the floor, feet toward screen-right: torso and thighs raised by the given degrees. */
function lying({ torso = 0, thigh = 0, knee = 175 }) {
  const hip = { x: 0.5, y: 0.85 };
  const kneeAt = go(hip, 90 - thigh, 0.2);
  return { hip, shoulder: go(hip, -90 + torso, 0.28), knee: kneeAt, ankle: go(kneeAt, 90 - thigh + (180 - knee), 0.2) };
}

/** Torso upright with one arm: upper arm along `upper`, elbow bent to `elbow`. */
function withArm(body, { upper = 180, elbow = 170 }) {
  const elbowAt = go(body.shoulder, upper, 0.15);
  return { ...body, elbow: elbowAt, wrist: S.rotateFrom(elbowAt, body.shoulder, elbow, 0.14) };
}

/** Both arms raised to `elevation` on average, the right one `lag` degrees behind the left. */
const frontArms = (elevation, lag = 0) => {
  const side = (deg) => {
    const shoulder = { x: 0.42, y: 0.35 };
    const elbow = go(shoulder, 180 + deg, 0.13);
    return { shoulder, elbow, wrist: go(elbow, 180 + deg, 0.12), hip: { x: 0.45, y: 0.62 } };
  };
  return { L: side(elevation + lag / 2), R: mirrored(side(elevation - lag / 2)) };
};

/** Three reps in one place, each starting with a hold at rest: how many reps were finished before frame i. */
function repsBefore(curve, rest) {
  let done = 0;
  return curve.map(({ angle }, i) => {
    if (i > 0 && angle === rest && curve[i - 1].angle !== rest) done++;
    return done;
  });
}

/** Walking lunges with the legs taking turns: the back leg steps back from the front one and folds under the hip. */
function walkingLungeFrames(curve, { rest, lean = 8, turn }) {
  const done = repsBefore(curve, rest);
  return curve.map(({ t, angle }, i) => {
    const k = (angle - rest) / (turn - rest);
    const { shoulder, ...front } = stand({ knee: angle, lean, shin: 0 });
    const { hip } = front;
    const ankle = between(front.ankle, { x: 0.1, y: 0.89 }, k);
    const reach = Math.min(0.399, Math.hypot(ankle.x - hip.x, ankle.y - hip.y));
    const back = { hip, knee: go(between(hip, ankle, 0.5), lineAngle(hip, ankle) - 90, Math.sqrt(0.04 - (reach / 2) ** 2)), ankle, toe: { x: ankle.x + 0.06, y: 0.95 } };
    const [L, R] = done[i] % 2 ? [back, front] : [front, back];
    return { t, landmarks: frontView({ L: { ...L, shoulder }, R }) };
  });
}

/** Burpees that travel: feet planted while the torso is near upright, a jump forward while standing. */
function burpeeBroadJumpFrames(curve, { rest, jump = 0.25, stagger = 0 }) {
  let x = 0.1;
  return curve.map(({ t, angle }, i) => {
    const standing = angle === rest;
    if (standing && i > 0) x += (jump / 0.5) * (t - curve[i - 1].t); // held for half a second
    const hip = { x, y: 0.7 };
    const ankle = go(hip, 180 + Math.max(0, angle - 60) * 3.4, 0.2);
    const near = { shoulder: go(hip, angle, 0.14), hip, knee: between(hip, ankle, 0.5), ankle, toe: { x: ankle.x + 0.03, y: ankle.y + 0.015 } };
    return { t, landmarks: frontView({ L: near, R: { ankle: { x: ankle.x - (standing ? stagger : 0), y: ankle.y } } }) };
  });
}

const armOnly = (lift) => ({ elbow, upper = 180, drift = 0, k, ...body }) =>
  sideView(withArm({ ...stand({ knee: 175 }), ...body }, { upper: upper + lift * drift * k, elbow }));

/**
 * pattern → {
 *   exercise  the catalogue entry its faults are tried on
 *   rest, turn   primary angle at the start of a clean rep and at its turning point
 *   seconds   time each way (default 1.5)
 *   pose(angle, options)   landmarks for one frame; options.k is 0 at rest, 1 at the turn
 *   byExercise   rest/turn/pose options for exercises with their own range
 *   faults    check id → what goes wrong: other rest/turn, `fast` lowering, or pose options
 * }
 */
export const REP_SETS = {
  squat: {
    exercise: 'frontsquat', rest: 172, turn: 80,
    pose: (knee, { lean = 28, k }) => sideView(stand({ knee, lean: lean * k })),
    faults: { depth: { turn: 122 }, lockout: { rest: 152 }, chest_up: { lean: 65 }, controlled_descent: { fast: true } },
  },
  sumoSquat: {
    exercise: 'sumosquat', rest: 172, turn: 95,
    pose: (knee, { cave = 0, k }) => {
      const ankle = { x: 0.32, y: 0.92 };
      const kneeAt = go(ankle, cave * k, 0.2);
      const L = { ankle, knee: kneeAt, hip: S.rotateFrom(kneeAt, ankle, knee, 0.18, -1) };
      return frontView({ L, R: mirrored(L) });
    },
    faults: { depth: { turn: 122 }, lockout: { rest: 155 }, knees_out: { cave: 20 }, controlled_descent: { fast: true } },
  },
  lunge: {
    exercise: 'splitsquat', rest: 172, turn: 92,
    pose: (knee, { lean = 10 }) => sideView(stand({ knee, lean })),
    faults: { depth: { turn: 120 }, lockout: { rest: 150 }, torso_upright: { lean: 45 }, controlled_descent: { fast: true } },
  },
  stepUp: {
    exercise: 'stepup', rest: 90, turn: 172,
    pose: (knee, { lean = 15 }) => sideView(stand({ knee, lean })),
    faults: { knee_bend: { rest: 122 }, lockout: { turn: 152 }, torso_upright: { lean: 50 }, controlled_descent: { fast: true } },
  },
  legPress: {
    exercise: 'legpress', rest: 170, turn: 85,
    pose: (knee) => sideView(stand({ knee })),
    faults: { depth: { turn: 118 }, lockout: { rest: 150 }, controlled_lowering: { fast: true } },
  },
  legExtension: {
    exercise: 'legextension', rest: 90, turn: 170,
    pose: (knee) => sideView(stand({ knee })),
    faults: { full_extension: { turn: 150 }, full_bend: { rest: 118 }, controlled_lowering: { fast: true } },
  },
  legCurl: {
    exercise: 'lyinglegcurl', rest: 170, turn: 70,
    pose: (knee, { lift = 0, k }) => sideView(lying({ knee: 360 - knee, torso: lift * k })),
    faults: { full_squeeze: { turn: 100 }, full_extension: { rest: 147 }, hips_still: { lift: 25 }, controlled_lowering: { fast: true } },
  },
  calfRaise: {
    exercise: 'calfraise', rest: 112, turn: 146,
    pose: (ankleAngle, { bend = 175 }) => {
      const toe = { x: 0.6, y: 0.95 };
      const ankle = go(toe, ankleAngle + 180, 0.1);
      const knee = go(ankle, 0, 0.2);
      const hip = go(knee, bend - 180, 0.2);
      return sideView({ toe, ankle, knee, hip, shoulder: go(hip, 0, 0.28) });
    },
    faults: { full_rise: { turn: 134.5 }, knees_straight: { bend: 140 }, controlled_lowering: { fast: true } },
  },
  hinge: {
    exercise: 'romaniandeadlift', rest: 172, turn: 90,
    pose: (hip, { knee }) => sideView(hinged({ hip, knee })),
    faults: { hinge_depth: { turn: 122 }, lockout: { rest: 152 }, soft_knees: { knee: 110 }, controlled_lowering: { fast: true } },
  },
  swing: {
    exercise: 'kettlebellswing', rest: 172, turn: 95, seconds: 0.7,
    pose: (hip, { knee = 145 }) => sideView(hinged({ hip, knee })),
    faults: { hinge_depth: { turn: 125 }, lockout: { rest: 152 }, soft_knees: { knee: 90 } },
  },
  floorPull: {
    exercise: 'deadlift', rest: 75, turn: 172,
    pose: (hip, { thigh = 130, knee = 172, k }) => sideView(hinged({ hip, thigh: thigh + (178 - thigh) * k, knee: 115 + (knee - 115) * k })),
    faults: { lockout: { turn: 152 }, knees_locked: { knee: 145 }, chest_up: { thigh: 170 }, controlled_lowering: { fast: true } },
  },
  hipExtension: {
    exercise: 'hipthrust', rest: 100, turn: 172,
    byExercise: {
      glutebridge: { rest: 125 }, shoulderbridge: { rest: 125 }, singlelegbridge: { rest: 125 }, backextension: { rest: 172, turn: 95 },
    },
    pose: (hip) => sideView(hinged({ hip })),
    faults: { full_extension: { turn: 152 }, full_range: { rest: 122 }, controlled_lowering: { fast: true } },
  },
  legReach: {
    exercise: 'donkeykick', rest: 90, turn: 170,
    pose: (hip, { sway = 0, k }) => sideView(hinged({ hip, thigh: hip + 90 + sway * k })),
    faults: { full_reach: { turn: 150 }, full_return: { rest: 118 }, trunk_still: { sway: 25 }, controlled_lowering: { fast: true } },
  },
  legAbduction: {
    exercise: 'sidelyingleglift', rest: 4, turn: 40,
    pose: (spread, { knee = 175 }) => frontView({ L: leg({ x: 0.46, y: 0.5 }, 180 + spread, knee), R: leg({ x: 0.54, y: 0.5 }, 180) }),
    faults: { lift_height: { turn: 27 }, full_return: { rest: 14.5 }, knees_straight: { knee: 140 }, controlled_lowering: { fast: true } },
  },
  pushup: {
    exercise: 'inclinepushup', rest: 165, turn: 80,
    pose: (elbow, { sag }) => sideView(prone({ elbow, sag })),
    faults: { depth: { turn: 105 }, lockout: { rest: 145 }, no_sag: { sag: 0.12 }, no_pike: { sag: -0.15 }, controlled_lowering: { fast: true } },
  },
  pikePushup: {
    exercise: 'pikepushup', rest: 165, turn: 85,
    pose: (elbow, { hip = 90 }) => sideView({ ...hinged({ hip }), ...armBelow(hinged({ hip }).shoulder, elbow) }),
    faults: { depth: { turn: 108 }, lockout: { rest: 145 }, hips_high: { hip: 150 }, controlled_lowering: { fast: true } },
  },
  benchPress: {
    exercise: 'benchpress', rest: 170, turn: 75,
    pose: (angle, { tilt = 5 }) => {
      const elbow = { x: 0.5, y: 0.6 };
      const wrist = go(elbow, tilt, 0.14);
      return sideView({ elbow, wrist, shoulder: S.rotateFrom(elbow, wrist, angle, 0.15) });
    },
    faults: { depth: { turn: 105 }, lockout: { rest: 145 }, forearms_vertical: { tilt: 40 }, controlled_lowering: { fast: true } },
  },
  overheadPress: {
    exercise: 'overheadpress', rest: 60, turn: 172,
    pose: (elbow, { lean = 5 }) => sideView(withArm(stand({ knee: 175, lean }), { upper: 20, elbow })),
    faults: { lockout: { turn: 145 }, full_range: { rest: 106 }, no_back_lean: { lean: -28 }, controlled_lowering: { fast: true } },
  },
  dip: {
    exercise: 'dip', rest: 170, turn: 80,
    pose: (elbow, { rock = 0, k }) => sideView(withArm(stand({ knee: 175, lean: 10 + rock * k }), { elbow })),
    faults: { depth: { turn: 106 }, lockout: { rest: 145 }, no_swing: { rock: 30 }, controlled_lowering: { fast: true } },
  },
  pullup: {
    exercise: 'chinup', rest: 170, turn: 30, frames: S.pullupFrames,
    faults: { chin_over_bar: { turn: 70 }, dead_hang: { rest: 145 }, even_pull: { lag: 30 }, controlled_lowering: { fast: true } },
  },
  pulldown: {
    exercise: 'latpulldown', rest: 170, turn: 30, frames: S.pullupFrames,
    faults: { bar_to_chin: { turn: 70 }, full_extension: { rest: 142 }, even_pull: { lag: 30 }, controlled_lowering: { fast: true } },
  },
  row: {
    exercise: 'bentoverrow', rest: 170, turn: 70,
    pose: (elbow, { heave = 0, k }) => sideView(withArm(hinged({ hip: 110 + heave * k }), { elbow })),
    faults: { full_squeeze: { turn: 106 }, full_extension: { rest: 143 }, no_swing: { heave: 25 }, controlled_lowering: { fast: true } },
  },
  invertedRow: {
    exercise: 'invertedrow', rest: 170, turn: 70,
    pose: (elbow, { sag }) => sideView(prone({ elbow, sag })),
    faults: { full_squeeze: { turn: 106 }, full_extension: { rest: 143 }, no_sag: { sag: 0.14 }, no_pike: { sag: -0.17 }, controlled_lowering: { fast: true } },
  },
  curl: {
    exercise: 'hammercurl', rest: 165, turn: 40, frames: S.curlFrames,
    faults: { full_extension: { rest: 140 }, full_squeeze: { turn: 80 }, elbow_pinned: { drift: 35 }, no_swing: { sway: 15 }, slow_lowering: { fast: true } },
  },
  elbowExtension: {
    exercise: 'skullcrusher', rest: 170, turn: 70,
    byExercise: { triceppushdown: { rest: 75, turn: 170, upper: 180 }, tricepkickback: { rest: 85, turn: 170, upper: 260 } },
    pose: (elbow, { upper = 0, ...options }) => armOnly(1)({ elbow, upper, ...options }),
    faults: { lockout: { rest: 147 }, full_bend: { turn: 104 }, elbow_pinned: { drift: 40 }, controlled_lowering: { fast: true } },
  },
  lateralRaise: {
    exercise: 'lateralraise', rest: 10, turn: 88,
    pose: (arm, { lag, k }) => frontView(frontArms(arm, lag * k || 0)),
    faults: { raise_height: { turn: 68 }, arms_down: { rest: 35 }, even_sides: { lag: 25 }, controlled_lowering: { fast: true } },
  },
  frontRaise: {
    exercise: 'frontraise', rest: 10, turn: 88,
    pose: (arm, { sway = 0, k }) => sideView(withArm(stand({ knee: 175, lean: sway * k }), { upper: 180 - arm })),
    faults: { raise_height: { turn: 68 }, arms_down: { rest: 35 }, no_swing: { sway: 18 }, controlled_lowering: { fast: true } },
  },
  trunkRaise: {
    exercise: 'situp', rest: 4, turn: 90,
    byExercise: { crunch: { rest: 2, turn: 28 }, swan: { rest: 2, turn: 32 } },
    pose: (torso) => sideView(lying({ torso, thigh: 0, knee: 170 })),
    faults: { raise_height: { turn: 60 }, full_return: { rest: 22 }, controlled_lowering: { fast: true } },
  },
  rollUp: {
    exercise: 'rollup', rest: 4, turn: 118, seconds: 2,
    pose: (torso, { knee }) => sideView(lying({ torso, knee })),
    faults: { raise_height: { turn: 80 }, full_return: { rest: 22 }, knees_straight: { knee: 120 }, controlled_lowering: { fast: true } },
  },
  legRaise: {
    exercise: 'lyinglegraise', rest: 175, turn: 88,
    pose: (hip, { knee }) => sideView(lying({ thigh: 180 - hip, knee })),
    faults: { raise_height: { turn: 116 }, full_lowering: { rest: 150 }, knees_straight: { knee: 120 }, controlled_lowering: { fast: true } },
  },
  hangingRaise: {
    exercise: 'hanginglegraise', rest: 172, turn: 80,
    byExercise: { toestobar: { turn: 50 }, hangingkneeraise: { knee: 90 } },
    pose: (hip, { sway = 0, knee, k }) => sideView(hinged({ hip, thigh: hip + sway * k, knee })),
    faults: { raise_height: { turn: 115 }, full_lowering: { rest: 150 }, no_swing: { sway: 40 }, knees_straight: { knee: 110 }, controlled_lowering: { fast: true } },
  },
  vUp: {
    exercise: 'vup', rest: 174, turn: 80,
    pose: (hip, { torsoShare = 0.5, knee }) =>
      sideView(lying({ torso: (180 - hip) * torsoShare, thigh: (180 - hip) * (1 - torsoShare), knee })),
    faults: { full_fold: { turn: 110, torsoShare: 0.6 }, chest_lifted: { torsoShare: 0.15 }, full_lowering: { rest: 150 }, knees_straight: { knee: 120 }, controlled_lowering: { fast: true } },
  },
  matLegs: {
    exercise: 'singlelegstretch', rest: 138, turn: 60,
    byExercise: { scissors: { kneeAtTurn: 172 } },
    pose: (hip, { torso = 22, kneeAtRest = 172, kneeAtTurn = 80, k }) =>
      sideView(lying({ torso, thigh: 180 - torso - hip, knee: kneeAtRest + (kneeAtTurn - kneeAtRest) * k })),
    faults: { raise_height: { turn: 90 }, full_reach: { rest: 121 }, leg_straightens: { kneeAtRest: 140 }, chest_lifted: { torso: 4 } },
  },
  mountainClimber: {
    exercise: 'mountainclimber', rest: 170, turn: 70, seconds: 0.5,
    pose: (hipAngle, { hipY = 0.62 }) => {
      const shoulder = { x: 0.3, y: 0.55 };
      const hip = { x: 0.55, y: hipY };
      return sideView({ shoulder, hip, knee: S.rotateFrom(hip, shoulder, hipAngle, 0.2, -1) });
    },
    faults: { raise_height: { turn: 110 }, full_extension: { rest: 148 }, hips_low: { hipY: 0.42 } },
  },
  highKnees: {
    exercise: 'highknees', rest: 172, turn: 85, seconds: 0.5,
    pose: (hip, { lean = 5 }) => sideView(hinged({ hip, thigh: hip - lean, knee: 120 })),
    faults: { raise_height: { turn: 115 }, full_extension: { rest: 150 }, torso_upright: { lean: 32 } },
  },
  thruster: {
    exercise: 'thruster', rest: 172, turn: 80,
    pose: (knee, { lean = 25, press = 172, k }) => sideView(withArm(stand({ knee, lean: lean * k }), { upper: 20, elbow: k < 0.02 ? press : 50 })),
    faults: { depth: { turn: 122 }, lockout: { rest: 152 }, chest_up: { lean: 65 }, press_lockout: { press: 140 }, controlled_descent: { fast: true } },
  },
  jumpSquat: {
    exercise: 'squatjump', rest: 172, turn: 85, seconds: 0.8,
    pose: (knee, { jump = 0.08, k }) => sideView(shift(stand({ knee }), 0, k < 0.02 ? -jump : 0)),
    faults: { depth: { turn: 111 }, full_extension: { rest: 152 }, leaves_floor: { jump: 0 } },
  },
  wallBall: {
    exercise: 'wallball', rest: 172, turn: 60,
    pose: (knee, { lean = 25, slump = 0, reach = 165, k }) =>
      sideView(withArm(stand({ knee, lean: slump + (lean - slump) * k, shin: (180 - knee) * 0.2 }), { upper: k < 0.02 ? 20 : 150, elbow: k < 0.02 ? reach : 50 })),
    faults: { depth: { turn: 80 }, lockout: { rest: 152 }, hips_open: { slump: 35, lean: 35 }, chest_up: { lean: 60 }, throw_reach: { reach: 130 } },
  },
  walkingLunge: {
    exercise: 'sandbaglunge', rest: 172, turn: 92, frames: walkingLungeFrames,
    faults: { back_knee_down: { turn: 110 }, stand_tall: { rest: 150 }, torso_upright: { lean: 45 } },
  },
  burpeeBroadJump: {
    exercise: 'burpeebroadjump', rest: 15, turn: 88, frames: burpeeBroadJumpFrames,
    faults: { chest_down: { turn: 77 }, jump_forward: { jump: 0.05 }, feet_level: { stagger: 0.15 } },
  },
  burpee: {
    exercise: 'burpee', rest: 4, turn: 86,
    pose: (lean, { legsBack = 1 }) => {
      const hip = { x: 0.45, y: 0.6 };
      return sideView({ hip, shoulder: go(hip, lean, 0.28), ...leg(hip, 180 + lean * legsBack) });
    },
    faults: { full_plank: { legsBack: 0.1 }, chest_down: { turn: 66 }, stand_tall: { rest: 24 } },
  },
  jumpingJack: {
    exercise: 'jumpingjack', rest: 12, turn: 165, seconds: 0.6,
    pose: (arm, { lag, step = 0.12, k }) => {
      const { L, R } = frontArms(arm, lag * k || 0);
      const ankle = { x: 0.45 - step * k, y: 0.95 };
      return frontView({ L: { ...L, ankle }, R: { ...R, ankle: { x: 1 - ankle.x, y: 0.95 } } });
    },
    faults: { raise_height: { turn: 135 }, arms_down: { rest: 45 }, legs_wide: { step: 0.03 }, even_sides: { lag: 40 } },
  },
};

function armBelow(shoulder, elbow) {
  const elbowAt = go(shoulder, 170, 0.12);
  return { elbow: elbowAt, wrist: S.rotateFrom(elbowAt, shoulder, elbow, 0.12) };
}

/** Three reps of an exercise; `fault` overrides the clean set. */
export function repFrames(exercise, fault = {}) {
  const set = REP_SETS[exercise.pattern];
  const { rest, turn, fast, ...options } = { rest: set.rest, turn: set.turn, ...set.byExercise?.[exercise.id], ...fault };
  const seconds = set.seconds ?? 1.5;
  const lowering = fast ? 0.3 : seconds;
  const [first, second] = exercise.concentricFirst ? [seconds, lowering] : [lowering, seconds];
  return posed(set, S.repCurve({ top: rest, bottom: turn, first, second }), { rest, turn, ...options });
}

/** An exercise's clean movement along any angle curve. */
export const framesOn = ({ pattern }, curve) => posed(REP_SETS[pattern], curve, REP_SETS[pattern]);

function posed(set, curve, { rest, turn, ...options }) {
  if (set.frames) return set.frames(curve, { rest, turn, ...options });
  return curve.map(({ t, angle }) => ({ t, landmarks: set.pose(angle, { ...options, k: (angle - rest) / (turn - rest) }) }));
}

// ---------- holds ----------

const standing = withArm(stand({ knee: 176, lean: 2 }), {});

/**
 * pattern → { exercise, pose(options), byExercise, faults }, as above but for a held
 * pose: options describe one moment, and each fault keeps the pose held but out of tolerance.
 */
export const HOLD_SETS = {
  plank: {
    exercise: 'plank',
    pose: ({ sag = 0, reach = 0, knee = 0 }) => {
      const body = prone({ elbow: 90, sag });
      return sideView({ ...body, knee: { x: body.knee.x, y: body.knee.y + knee }, elbow: go(body.shoulder, 180 + reach, 0.14) });
    },
    faults: { no_sag: { sag: 0.12 }, no_pike: { sag: -0.14 }, shoulders_stacked: { reach: 32 }, legs_straight: { knee: 0.08 } },
  },
  sidePlank: {
    exercise: 'sideplank',
    pose: ({ sag = 0, reach = 0 }) => {
      const shoulder = { x: 0.3, y: 0.6 };
      const ankle = { x: 0.82, y: 0.85 };
      const hip = between(shoulder, ankle, 0.45);
      const lower = { shoulder, hip: { x: hip.x, y: hip.y + sag * 0.55 }, ankle, knee: between(hip, ankle, 0.5), elbow: go(shoulder, 180 + reach, 0.15) };
      return frontView({ L: lower, R: shift(lower, 0.01, -0.03) });
    },
    faults: { no_sag: { sag: 0.15 }, no_pike: { sag: -0.18 }, shoulders_stacked: { reach: 32 } },
  },
  seatedHold: {
    exercise: 'wallsit',
    byExercise: { squathold: { knee: 80, shin: 20, lean: 30 } },
    pose: ({ knee = 90, shin = 0, lean = 2 }) => sideView(stand({ knee, shin, lean })),
    faults: { knee_angle: { knee: 115, shin: -25 }, thighs_level: { knee: 98, shin: 25 }, torso_upright: { lean: 28 } },
  },
  bridgeHold: {
    exercise: 'glutebridgehold',
    pose: ({ hip = 172, knee = 85 }) => {
      const hipAt = { x: 0.5, y: 0.7 };
      const shoulder = go(hipAt, 250, 0.28);
      const kneeAt = S.rotateFrom(hipAt, shoulder, hip, 0.2, 1);
      return sideView({ hip: hipAt, shoulder, knee: kneeAt, ankle: S.rotateFrom(kneeAt, hipAt, knee, 0.2, -1) });
    },
    faults: { hips_high: { hip: 150 }, knee_angle: { knee: 125 } },
  },
  hangHold: {
    exercise: 'deadhang',
    pose: ({ elbow = 174, swing = 0 }) => {
      const wrist = { x: 0.5, y: 0.1 };
      const elbowAt = go(wrist, 180 + swing, 0.14);
      const shoulder = S.rotateFrom(elbowAt, wrist, elbow, 0.15);
      return sideView({ wrist, elbow: elbowAt, shoulder, hip: go(shoulder, 180 + swing, 0.28) });
    },
    faults: { arms_straight: { elbow: 146 }, no_swing: { swing: 18 } },
  },
  liftedHold: {
    exercise: 'hollowhold',
    byExercise: { boathold: { torso: 50, legs: 35 }, teaserhold: { torso: 50, legs: 45 }, hundred: { torso: 22, legs: 45 } },
    pose: ({ torso = 22, legs = 25, knee = 175 }) => {
      const body = lying({ torso });
      return sideView({ ...body, ...leg(body.hip, 90 - legs, knee) });
    },
    faults: { legs_lifted: { legs: 58 }, chest_lifted: { torso: 8 }, legs_straight: { knee: 130 } },
  },
};

/** What everyone does before and after a hold: stand there, arms down. */
const NOT_HOLDING = {
  side: sideView(standing),
  front: frontView({ L: { ...standing, ...shift(standing, -0.08, 0) }, R: shift(standing, 0.08, 0) }),
};

/**
 * `seconds` of a hold exercise. `at(t)` returns pose options for that moment (e.g. a
 * fault), or null for "out of position".
 */
export function holdFrames(exercise, seconds, at = () => ({})) {
  const set = HOLD_SETS[exercise.pattern];
  return S.angleCurve([[seconds, 0, 0]]).map(({ t }) => {
    const options = at(t);
    return { t, landmarks: options ? set.pose({ ...set.byExercise?.[exercise.id], ...options }) : NOT_HOLDING[exercise.view] };
  });
}
