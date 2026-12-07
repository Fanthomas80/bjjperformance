// Built-in exercise library and the default 21-day Push/Pull template.
// Exercise ids are stable: never rename an existing id (history references it).
// Bump TEMPLATE_VERSION when the template changes; existing blocks keep their own copy.

import { hiitTotalSec } from './hiit.js';

export const DEFAULT_TEMPLATE_ID = 'tpl-bjj-pushpull-21';
export const TEMPLATE_VERSION = 1;

/**
 * type:      weighted | bodyweight | timed | carry | cardio
 * category:  lower | push | pull | power | grip | core | cardio
 * region:    upper | lower | none   (drives progression percentages)
 * increment: smallest practical load jump in kg
 */
const ex = (id, name, type, category, region, increment, rest, instructions) =>
  ({ id, name, type, category, region, increment, rest, instructions, builtIn: true, hidden: false });

export const BUILTIN_EXERCISES = [
  // Lower body
  ex('ex-back-squat', 'Back Squat', 'weighted', 'lower', 'lower', 2.5, 150,
    'Bar on upper back, feet shoulder-width. Breathe into the belly and brace, sit down between the hips to a depth you control with a neutral spine, then drive up through the mid-foot.'),
  ex('ex-front-squat', 'Front Squat', 'weighted', 'lower', 'lower', 2.5, 150,
    'Bar in front-rack on the shoulders, elbows high. Stay upright, knees track over toes, drive up keeping elbows up.'),
  ex('ex-goblet-squat', 'Goblet Squat', 'weighted', 'lower', 'lower', 2, 90,
    'Hold a dumbbell or kettlebell at the chest. Sit between the heels with an upright torso, pause briefly at the bottom, stand tall.'),
  ex('ex-trap-bar-deadlift', 'Trap Bar Deadlift', 'weighted', 'lower', 'lower', 2.5, 150,
    'Stand centred in the trap bar. Hips back, flat back, lats tight ("protect the armpits"). Push the floor away and lock out with glutes, not lower back.'),
  ex('ex-romanian-deadlift', 'Romanian Deadlift', 'weighted', 'lower', 'lower', 2.5, 120,
    'Soft knees, push hips back while the bar slides down the thighs. Stop when hamstrings are loaded and the back would round. Squeeze glutes to stand.'),
  ex('ex-bulgarian-split-squat', 'Bulgarian Split Squat', 'weighted', 'lower', 'lower', 2, 90,
    'Rear foot on a bench, dumbbells in hands (log weight per dumbbell). Descend under control until the rear knee nearly touches the floor; drive through the front foot. Reps are per leg.'),
  ex('ex-hip-thrust', 'Barbell Hip Thrust', 'weighted', 'lower', 'lower', 2.5, 90,
    'Upper back on bench, bar padded over hips. Tuck the chin and ribs, drive hips up to full extension, pause one second.'),
  ex('ex-walking-lunge', 'Walking Lunge', 'weighted', 'lower', 'lower', 2, 90,
    'Dumbbells at your sides. Long controlled steps, back knee kisses the floor, torso tall. Reps per leg.'),
  // Push
  ex('ex-bench-press', 'Bench Press', 'weighted', 'push', 'upper', 2.5, 150,
    'Shoulder blades pinched and down, slight arch, feet planted. Lower to mid-chest with forearms vertical, press up and slightly back. Use a spotter or safeties.'),
  ex('ex-incline-db-press', 'Incline Dumbbell Press', 'weighted', 'push', 'upper', 2, 90,
    'Bench at 30°. Lower dumbbells to upper chest with elbows ~45° from the torso, press up without clanging. Log weight per dumbbell.'),
  ex('ex-overhead-press', 'Standing Overhead Press', 'weighted', 'push', 'upper', 2.5, 120,
    'Squeeze glutes and brace. Press the bar in a straight line, moving the head back then through. Lock out overhead with biceps by the ears.'),
  ex('ex-seated-db-press', 'Seated Dumbbell Shoulder Press', 'weighted', 'push', 'upper', 2, 90,
    'Back supported, dumbbells at ear height, press up without flaring the ribs. Log weight per dumbbell.'),
  ex('ex-landmine-press', 'Half-Kneeling Landmine Press', 'weighted', 'push', 'upper', 2.5, 90,
    'Half-kneeling, press the bar up and forward while the trunk stays square. Shoulder-friendly alternative to overhead pressing.'),
  ex('ex-dips', 'Parallel Bar Dips', 'bodyweight', 'push', 'upper', 2.5, 90,
    'Shoulders down and back, slight forward lean, lower until shoulders are just below elbows (only as deep as is pain-free). Add load with a belt when 3×8 is easy.'),
  ex('ex-push-up', 'Push-up', 'bodyweight', 'push', 'upper', 2.5, 60,
    'Body in a straight line, hands under shoulders, chest to a fist height from the floor, full lockout.'),
  ex('ex-triceps-pushdown', 'Cable Triceps Pushdown', 'weighted', 'push', 'upper', 2.5, 60,
    'Elbows pinned to the sides, extend fully and squeeze, control the return.'),
  // Pull
  ex('ex-pull-up', 'Pull-up', 'bodyweight', 'pull', 'upper', 2.5, 120,
    'Full hang, pull the chest toward the bar by driving elbows down. Log added load in the weight field (leave empty for bodyweight). Use a band if needed.'),
  ex('ex-chest-supported-row', 'Chest-Supported Dumbbell Row', 'weighted', 'pull', 'upper', 2, 90,
    'Chest on an incline bench. Row the dumbbells to the hips, pause, lower fully. Log weight per dumbbell.'),
  ex('ex-barbell-row', 'Barbell Row', 'weighted', 'pull', 'upper', 2.5, 120,
    'Hinge to ~45°, flat back. Pull the bar to the lower ribs, control the descent.'),
  ex('ex-lat-pulldown', 'Lat Pulldown', 'weighted', 'pull', 'upper', 2.5, 90,
    'Slight lean back, pull the bar to the upper chest leading with the elbows, full stretch at the top.'),
  ex('ex-one-arm-db-row', 'One-Arm Dumbbell Row', 'weighted', 'pull', 'upper', 2, 60,
    'Hand and knee on bench, flat back. Row toward the hip, pause, full stretch. Reps per side.'),
  ex('ex-face-pull', 'Face Pull', 'weighted', 'pull', 'upper', 2.5, 45,
    'Rope at face height. Pull to the forehead with elbows high and thumbs back; finish with external rotation. Shoulder health for grappling.'),
  ex('ex-hammer-curl', 'Hammer Curl', 'weighted', 'pull', 'upper', 2, 45,
    'Neutral grip, elbows fixed, curl and lower under control. Strengthens forearms for gi grips.'),
  ex('ex-inverted-row', 'Inverted Row', 'bodyweight', 'pull', 'upper', 2.5, 60,
    'Under a bar or rings with a rigid body; pull the chest to the bar.'),
  // Power
  ex('ex-box-jump', 'Box Jump', 'bodyweight', 'power', 'none', 0, 90,
    'Moderate box height. Arm swing, jump explosively, land softly in a quarter squat. Step down — do not jump down. Stop the set if speed drops.'),
  ex('ex-broad-jump', 'Broad Jump', 'bodyweight', 'power', 'none', 0, 90,
    'Swing the arms and jump forward as far as possible, stick a quiet landing. Full reset between reps.'),
  ex('ex-plyo-push-up', 'Plyometric Push-up', 'bodyweight', 'power', 'none', 0, 60,
    'Lower under control, push explosively so the hands leave the floor, land softly. Elevate the hands if needed to keep reps fast.'),
  ex('ex-kb-swing', 'Kettlebell Swing', 'weighted', 'power', 'none', 4, 60,
    'Hinge, hike the bell back, snap the hips so the bell floats to chest height. Arms are ropes; power comes from the hips.'),
  ex('ex-med-ball-chest-pass', 'Medicine Ball Chest Pass', 'weighted', 'power', 'none', 1, 60,
    'Athletic stance, throw the ball explosively against a wall from the chest. Catch and reset.'),
  ex('ex-med-ball-slam', 'Medicine Ball Slam', 'weighted', 'power', 'none', 1, 60,
    'Reach overhead, slam the ball into the floor using the trunk and lats. Reset each rep.'),
  // Grip
  ex('ex-farmers-carry', "Farmer's Carry", 'carry', 'grip', 'upper', 2, 90,
    'Heavy dumbbells or handles, tall posture, short quick steps. Log weight per hand and distance in metres.'),
  ex('ex-suitcase-carry', 'Suitcase Carry', 'carry', 'core', 'upper', 2, 60,
    'One heavy weight on one side; stay perfectly upright. Switch hands halfway. Log weight and total distance.'),
  ex('ex-towel-hang', 'Towel Hang', 'timed', 'grip', 'none', 0, 90,
    'Drape two towels over a pull-up bar and hang with a gi-style grip. Shoulders engaged. Log seconds.'),
  ex('ex-dead-hang', 'Dead Hang', 'timed', 'grip', 'none', 0, 90,
    'Hang from the bar with an overhand grip, shoulders active. Log seconds.'),
  ex('ex-plate-pinch', 'Plate Pinch', 'timed', 'grip', 'none', 0, 60,
    'Pinch two smooth plates together and hold. Log seconds.'),
  // Core
  ex('ex-pallof-press', 'Pallof Press', 'weighted', 'core', 'none', 2.5, 45,
    'Cable at chest height, stand side-on. Press the handle straight out and resist rotation for 2 seconds. Reps per side.'),
  ex('ex-dead-bug', 'Dead Bug', 'bodyweight', 'core', 'none', 0, 45,
    'On your back, lower back pressed into the floor. Extend opposite arm and leg slowly while exhaling. Reps per side.'),
  ex('ex-side-plank', 'Side Plank', 'timed', 'core', 'none', 0, 45,
    'Elbow under shoulder, body in a straight line, hips high. Seconds per side.'),
  ex('ex-plank', 'Front Plank', 'timed', 'core', 'none', 0, 45,
    'Forearms down, squeeze glutes, ribs down. Log seconds.'),
  ex('ex-ab-wheel', 'Ab Wheel Rollout', 'bodyweight', 'core', 'none', 0, 60,
    'From the knees, roll out only as far as you can keep a hollow, braced trunk. Pull back with the abs.'),
  ex('ex-hanging-knee-raise', 'Hanging Knee Raise', 'bodyweight', 'core', 'none', 0, 60,
    'Hang from the bar, curl the pelvis up and bring the knees to the chest without swinging.'),
  // Cardio
  ex('ex-bike-intervals', 'Air Bike Intervals', 'cardio', 'cardio', 'none', 0, 60,
    'Use the HIIT timer preset. Work intervals hard (RPE 9), recoveries very easy. Log total minutes including warm-up and cool-down.'),
  ex('ex-row-intervals', 'Rowing Intervals', 'cardio', 'cardio', 'none', 0, 60,
    'Rowing ergometer intervals: legs–body–arms on the drive. Same structure as the HIIT timer preset. Log total minutes.'),
  ex('ex-zone2', 'Zone 2 Aerobic', 'cardio', 'cardio', 'none', 0, 60,
    'Bike, rower, incline walk or easy jog at conversational pace (RPE 3–4, nasal breathing). Log minutes.'),
  ex('ex-easy-walk', 'Easy Walk', 'cardio', 'cardio', 'none', 0, 0,
    'Relaxed walk outdoors. Log minutes.'),
];

export const WEEKS = [
  { number: 1, rpe: 7, rir: 3, label: 'Establish', focus: 'RPE 7 (~3 reps in reserve). Establish working weights; leave every set with clean reps to spare.' },
  { number: 2, rpe: 8, rir: 2, label: 'Build', focus: 'RPE 8 (~2 reps in reserve). Upper body +~2.5%, lower body +2.5–5% where last week was earned.' },
  { number: 3, rpe: 8, rir: 2, label: 'Consolidate & taper', focus: 'RPE 8. Maintain or nudge weights. Final strength sessions cut volume ~35%; HIIT becomes easy aerobic work before returning to BJJ.' },
];

const P = (exerciseId, sets, target, rest, extra = {}) => ({ exerciseId, sets, rest, ...target, ...extra });

const WORKOUTS = {
  pushA: {
    title: 'Push A · Strength', short: 'Push A', kind: 'strength', durationMin: 60,
    objective: 'Heavy squatting and pressing for maximal strength. Jumps first while fresh for explosive hip extension.',
    exercises: [
      P('ex-box-jump', 3, { reps: 3 }, 90, { intent: 'power' }),
      P('ex-back-squat', 4, { reps: 5 }, 150),
      P('ex-bench-press', 4, { reps: 5 }, 150),
      P('ex-overhead-press', 3, { reps: 6 }, 120),
      P('ex-dips', 3, { reps: 8 }, 90),
      P('ex-pallof-press', 3, { reps: 10, perSide: true }, 45),
    ],
  },
  pullA: {
    title: 'Pull A · Strength', short: 'Pull A', kind: 'strength', durationMin: 60,
    objective: 'Heavy hinging and pulling for posterior-chain and back strength, plus loaded carries for grip and trunk.',
    exercises: [
      P('ex-kb-swing', 3, { reps: 10 }, 60, { intent: 'power' }),
      P('ex-trap-bar-deadlift', 4, { reps: 5 }, 150),
      P('ex-pull-up', 4, { reps: 5 }, 120),
      P('ex-chest-supported-row', 3, { reps: 8 }, 90),
      P('ex-farmers-carry', 3, { distanceM: 40 }, 90),
      P('ex-hanging-knee-raise', 3, { reps: 10 }, 60),
    ],
  },
  hiit: {
    title: 'HIIT · Core', short: 'HIIT', kind: 'conditioning', durationMin: 45,
    objective: 'Repeatable high-intensity efforts that mimic scrambles and hard exchanges, then anti-extension and anti-rotation core work.',
    exercises: [
      P('ex-bike-intervals', 1, { minutes: 26 }, 120, { intent: 'conditioning', hiit: true }),
      P('ex-dead-bug', 3, { reps: 8, perSide: true }, 45),
      P('ex-side-plank', 3, { seconds: 30, perSide: true }, 45),
      P('ex-ab-wheel', 3, { reps: 8 }, 60),
    ],
  },
  aerobic: {
    title: 'Aerobic Conditioning · Core', short: 'Zone 2', kind: 'conditioning', durationMin: 45,
    objective: 'Light aerobic work replaces the final HIIT session to arrive fresh for BJJ. Conversational pace only.',
    exercises: [
      P('ex-zone2', 1, { minutes: 30 }, 60, { intent: 'aerobic' }),
      P('ex-dead-bug', 2, { reps: 8, perSide: true }, 45),
      P('ex-side-plank', 2, { seconds: 30, perSide: true }, 45),
    ],
  },
  pushB: {
    title: 'Push B · Hypertrophy & Power', short: 'Push B', kind: 'strength', durationMin: 55,
    objective: 'Moderate-rep pressing and single-leg work for muscle, with fast plyometric push-ups for upper-body power.',
    exercises: [
      P('ex-plyo-push-up', 3, { reps: 5 }, 60, { intent: 'power' }),
      P('ex-bulgarian-split-squat', 3, { reps: 8, perSide: true }, 90),
      P('ex-incline-db-press', 4, { reps: 8 }, 90),
      P('ex-seated-db-press', 3, { reps: 10 }, 90),
      P('ex-triceps-pushdown', 3, { reps: 12 }, 60),
      P('ex-ab-wheel', 3, { reps: 8 }, 60),
    ],
  },
  pullB: {
    title: 'Pull B · Hypertrophy & Grip', short: 'Pull B', kind: 'strength', durationMin: 55,
    objective: 'Moderate-rep hinging and pulling for muscle, gi-specific grip endurance and shoulder-health work.',
    exercises: [
      P('ex-broad-jump', 3, { reps: 3 }, 90, { intent: 'power' }),
      P('ex-romanian-deadlift', 3, { reps: 8 }, 120),
      P('ex-lat-pulldown', 3, { reps: 10 }, 90),
      P('ex-one-arm-db-row', 3, { reps: 10, perSide: true }, 60),
      P('ex-face-pull', 3, { reps: 15 }, 45),
      P('ex-towel-hang', 3, { seconds: 30 }, 90),
      P('ex-hammer-curl', 2, { reps: 12 }, 45),
    ],
  },
};

// Sunday → Saturday
const WEEK_PATTERN = ['pushA', 'pullA', 'hiit', null, 'pushB', 'pullB', null];
const HIIT_BY_WEEK = [
  { warmup: 300, work: 30, recovery: 90, rounds: 8, cooldown: 300 },
  { warmup: 300, work: 30, recovery: 90, rounds: 10, cooldown: 300 },
];
const TAPER_FACTOR = 0.65; // ~35% fewer sets in the final strength sessions

const REST_DAY = {
  type: 'rest', key: 'rest', title: 'Rest & Recovery', short: 'Rest', kind: 'rest', durationMin: 20,
  objective: 'Mobility 10–15 min (hips, thoracic spine, shoulders) and an optional 20–30 min easy walk. Prioritise 7–9 h of sleep and protein intake.',
  exercises: [],
};

function buildDay(index) {
  const week = Math.floor(index / 7);
  const weekInfo = WEEKS[week];
  let key = WEEK_PATTERN[index % 7];
  if (!key) return { index, ...REST_DAY, exercises: [] };
  if (key === 'hiit' && week === 2) key = 'aerobic';
  const workout = WORKOUTS[key];
  const isTaper = week === 2 && (key === 'pushB' || key === 'pullB');

  const exercises = workout.exercises.map((base, i) => {
    const p = { slot: `${key}-${i + 1}`, ...JSON.parse(JSON.stringify(base)) };
    p.rpe = p.intent ? null : weekInfo.rpe;
    if (p.intent === 'power') p.note = 'Power: fast, crisp reps. Stop the set before speed drops.';
    if (p.intent === 'aerobic') p.note = 'Conversational pace, RPE 3–4.';
    if (p.hiit) {
      const cfg = HIIT_BY_WEEK[Math.min(week, HIIT_BY_WEEK.length - 1)];
      p.hiit = { ...cfg };
      p.minutes = Math.round(hiitTotalSec(cfg) / 60);
      p.note = `${cfg.rounds} × ${cfg.work}s hard (RPE 9) / ${cfg.recovery}s easy, with ${cfg.warmup / 60} min warm-up and ${cfg.cooldown / 60} min cool-down. Use the HIIT timer.`;
    } else {
      delete p.hiit;
    }
    if (isTaper) p.sets = Math.max(1, Math.ceil(p.sets * TAPER_FACTOR));
    return p;
  });

  return {
    index,
    type: 'workout',
    key,
    title: isTaper ? `${workout.title} (Taper)` : workout.title,
    short: workout.short,
    kind: workout.kind,
    durationMin: isTaper ? Math.round(workout.durationMin * 0.75) : workout.durationMin,
    objective: isTaper
      ? `${workout.objective} Taper: ~35% fewer sets to shed fatigue before returning to BJJ. Keep loads, stop well short of failure.`
      : workout.objective,
    exercises,
  };
}

export function buildDefaultTemplate() {
  return {
    id: DEFAULT_TEMPLATE_ID,
    version: TEMPLATE_VERSION,
    name: 'BJJ Off-Mat Strength · 21 days Push/Pull',
    description: '3-week Push/Pull strength and hypertrophy block with HIIT, power, grip and core work. Week starts Sunday; sessions ≤ 60 min.',
    lengthDays: 21,
    weeks: JSON.parse(JSON.stringify(WEEKS)),
    days: Array.from({ length: 21 }, (_, i) => buildDay(i)),
  };
}
