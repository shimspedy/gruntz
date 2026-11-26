/**
 * Plans written for Gruntz itself, merged into the generated library at load time
 * (workoutPlans.json comes from an external build and must not be hand-edited).
 *
 * `audience: 'military'` plans are test, ruck, swim and selection prep. Civilians never
 * see them; they get the running plans at the bottom. Every number is a training
 * prescription, not an official standard: the standards they aim at are named in
 * the descriptions so the athlete can check them.
 *
 * Runs, rucks and swims are prescribed by time with the distance and load in the
 * notes, because the session logger records time for cardio.
 */
import type { PlanDay, PlanExerciseInfo, PlanExerciseSlot, PlanLevel, PlanEquipmentAccess, WorkoutPlan } from './workoutPlans';

// ─── Exercises these plans add to the library ────────────────────────────────────
const info = (name: string, primary: string[], equipment: string[], pattern: string, video: string, match: PlanExerciseInfo['video_match'] = 'exact'): PlanExerciseInfo => ({
  name, primary_muscles: primary, secondary_muscles: [], equipment, movement_pattern: pattern,
  video_key: video, video_match: match, match_score: null, alternative_video_keys: [],
});

export const GRUNTZ_EXERCISES: Record<string, PlanExerciseInfo> = {
  'gz-ruck': info('Ruck March', ['Quadriceps', 'Glutes', 'Calves'], ['Ruck'], 'Carry', 'incline-treadmill-walk', 'similar'),
  'gz-easy-run': info('Easy Run', ['Quadriceps', 'Calves'], ['Bodyweight'], 'Cardio', 'long-run'),
  'gz-tempo-run': info('Tempo Run', ['Quadriceps', 'Calves'], ['Bodyweight'], 'Cardio', 'tempo-run'),
  'gz-run-intervals': info('Run Intervals', ['Glutes', 'Hamstrings', 'Quadriceps'], ['Bodyweight'], 'Cardio', 'running-intervals'),
  'gz-walk-run': info('Walk-Run Intervals', ['Quadriceps', 'Calves'], ['Bodyweight'], 'Cardio', 'running-intervals', 'similar'),
  'gz-long-run': info('Long Run', ['Quadriceps', 'Calves'], ['Bodyweight'], 'Cardio', 'long-run'),
  'gz-swim': info('Freestyle Swim', ['Back', 'Shoulders'], ['Pool'], 'Cardio', 'freestyle-swim'),
  'gz-swim-intervals': info('Swim Intervals', ['Back', 'Shoulders'], ['Pool'], 'Cardio', 'swim-sprint-intervals'),
  'gz-sidestroke': info('Combat Sidestroke', ['Back', 'Shoulders'], ['Pool'], 'Cardio', 'breaststroke-swim', 'similar'),
  'gz-swim-kick': info('Swim Kick Drill', ['Quadriceps', 'Glutes'], ['Pool'], 'Cardio', 'swim-kick-drill'),
  'gz-hand-release-push-up': info('Hand-Release Push-Up', ['Chest', 'Triceps'], ['Bodyweight'], 'Push', 'push-up', 'substitute'),
  'gz-dead-hang': info('Dead Hang', ['Forearms', 'Back'], ['Pull-Up Bar'], 'Pull', 'dead-hang'),
  'gz-weighted-pull-up': info('Weighted Pull-Up', ['Back', 'Biceps'], ['Pull-Up Bar', 'Weight'], 'Pull', 'weighted-pull-ups'),
  'gz-negative-pull-up': info('Negative Pull-Up', ['Back', 'Biceps'], ['Pull-Up Bar'], 'Pull', 'pull-ups', 'substitute'),
  'gz-sandbag-lift': info('Sandbag Lift to Platform', ['Glutes', 'Shoulders', 'Back'], ['Sandbag'], 'Hinge', 'hang-clean', 'similar'),
  'gz-water-can-carry': info('Water Can Carry', ['Forearms', 'Trapezius', 'Core'], ['Dumbbell'], 'Carry', 'dumbbell-farmer-carry', 'substitute'),
  'gz-row-intervals': info('Row Intervals', ['Back', 'Quadriceps'], ['Machine'], 'Cardio', 'rowing-intervals'),
  'gz-heel-toe-walk': info('Heel and Toe Walks', ['Calves'], ['Bodyweight'], 'Mobility', 'heel-and-toe-walks'),
  'reverse-lunge-bw': info('Bodyweight Reverse Lunge', ['Quadriceps', 'Glutes'], ['Bodyweight'], 'Lunge', 'bodyweight-reverse-lunge'),
  'gz-pelvic-floor': info('Breathing and Pelvic Floor Reset', ['Core'], ['Bodyweight'], 'Core', 'dead-bug', 'similar'),
};

// Names for exercises the generated library already has, so slots read the same.
const LIBRARY_NAMES: Record<string, string> = {
  'push-up': 'Push-Up', 'pull-up': 'Pull-Up', 'chin-up': 'Chin-Up', plank: 'Plank', 'side-plank': 'Side Plank',
  'trap-bar-deadlift': 'Trap Bar Deadlift', 'kettlebell-swing': 'Kettlebell Swing', 'farmers-carry': "Farmer's Carry",
  'sled-drag': 'Sled Drag', 'sled-push': 'Sled Push', burpee: 'Burpee', sprint: 'Sprint', 'bodyweight-squat': 'Bodyweight Squat',
  'dumbbell-goblet-squat': 'Dumbbell Goblet Squat', 'dumbbell-step-up': 'Dumbbell Step-Up', 'walking-lunge': 'Walking Lunge',
  'dead-bug': 'Dead Bug', 'bird-dog': 'Bird Dog', 'glute-bridge': 'Glute Bridge', 'inverted-row': 'Inverted Row',
  'mountain-climber': 'Mountain Climber', 'bear-crawl': 'Bear Crawl', 'incline-push-up': 'Incline Push-Up',
  'knee-push-up': 'Knee Push-Up', crunch: 'Crunch', 'flutter-kicks': 'Flutter Kick', 'hanging-knee-raise': 'Hanging Knee Raise',
  'reverse-lunge': 'Reverse Lunge', 'dumbbell-row': 'Dumbbell Row', 'barbell-back-squat': 'Barbell Back Squat',
  'box-jump': 'Box Jump', 'rowing-machine': 'Rowing Machine', 'stationary-bike': 'Stationary Bike',
};

/** Video keys for library exercises (the generated file's own match for each). */
const LIBRARY_VIDEO: Record<string, string> = {
  'push-up': 'push-up', 'pull-up': 'pull-ups', 'chin-up': 'chin-ups', plank: 'front-plank', 'side-plank': 'elbow-side-plank',
  'trap-bar-deadlift': 'trap-bar-deadlift', 'kettlebell-swing': 'kettlebell-swing', 'farmers-carry': 'dumbbell-farmer-carry',
  'sled-drag': 'sled-pull', 'sled-push': 'sled-push', burpee: 'burpee', sprint: 'running-intervals', 'bodyweight-squat': 'bodyweight-squat',
  'dumbbell-goblet-squat': 'dumbbell-goblet-squat', 'dumbbell-step-up': 'dumbbell-step-up-low', 'walking-lunge': 'lunge-walking',
  'dead-bug': 'dead-bug', 'bird-dog': 'bird-dog', 'glute-bridge': 'glute-bridge', 'inverted-row': 'inverted-row',
  'mountain-climber': 'mountain-climber', 'bear-crawl': 'bear-crawl', 'incline-push-up': 'incline-push-up',
  'knee-push-up': 'bodyweight-knee-push-ups', crunch: 'crunches', 'flutter-kicks': 'dead-bug', 'hanging-knee-raise': 'hanging-knee-raises',
  'reverse-lunge': 'bodyweight-reverse-lunge', 'dumbbell-row': 'dumbbell-single-arm-row', 'barbell-back-squat': 'barbell-squat',
  'box-jump': 'box-jump', 'rowing-machine': 'rowing-machine-steady-state', 'stationary-bike': 'steady-state-ride',
};

// ─── Small builders ──────────────────────────────────────────────────────────────
type Slot = Omit<PlanExerciseSlot, 'order' | 'name' | 'video_key'>;

const nameOf = (id: string) => GRUNTZ_EXERCISES[id]?.name ?? LIBRARY_NAMES[id] ?? id;
const videoOf = (id: string) => GRUNTZ_EXERCISES[id]?.video_key ?? LIBRARY_VIDEO[id] ?? null;

/** Reps. `reps` may be a whole prescription spread over the sets with `total`. */
const r = (id: string, sets: number, reps: number, rest = 60, notes?: string, extra: Partial<Slot> = {}): Slot => {
  const slot: Slot = { exercise_id: id, measure: 'reps', sets, reps: Math.max(1, Math.round(reps)), rest_seconds: rest, ...(notes ? { notes } : {}), ...extra };
  // AMRAP and to-failure sets have no target count (as in the generated library), so the
  // session leaves the reps blank instead of prefilling a meaningless 1.
  if (slot.measure === 'amrap' || slot.measure === 'failure') delete slot.reps;
  return slot;
};
/** Timed: holds, runs, rucks, swims. */
const t = (id: string, sets: number, seconds: number, rest = 60, notes?: string): Slot => ({
  exercise_id: id, measure: 'time', sets, duration_seconds: Math.max(10, Math.round(seconds)), rest_seconds: rest, ...(notes ? { notes } : {}),
});
const min = (m: number) => Math.round(m * 60);

interface DaySpec { title: string; minutes: number; slots: Slot[] }
const day = (title: string, minutes: number, slots: Slot[]): DaySpec => ({ title, minutes, slots });

interface PlanSpec {
  id: string;
  title: string;
  description: string;
  categories: string[];
  goal: string;
  goals: string[];
  level: PlanLevel;
  weeks: number;
  equipment: string[];
  access: PlanEquipmentAccess;
  audience?: 'military';
  /** The days of one week. */
  week: (w: number) => DaySpec[];
}

/**
 * A day's length from what it prescribes: work plus rest for every set, about three
 * seconds a rep, and a few minutes for set-up and moving between exercises. Rounded
 * to 5 minutes so a day never promises "~45 min" for 25 minutes of work.
 */
function dayMinutes(slots: Slot[]): number {
  let seconds = 0;
  for (const s of slots) {
    const work = s.measure === 'time' ? s.duration_seconds ?? 0 : s.measure === 'reps' ? (s.reps ?? 10) * 3 : 60;
    seconds += s.sets * work + Math.max(0, s.sets - 1) * s.rest_seconds + 60;
  }
  return Math.max(10, Math.round((seconds / 60 + 3) / 5) * 5);
}

function build(spec: PlanSpec): WorkoutPlan {
  const days: PlanDay[] = [];
  for (let w = 1; w <= spec.weeks; w += 1) {
    spec.week(w).forEach((d, i) => {
      days.push({
        id: `${spec.id}-w${w}d${i + 1}`,
        index: days.length + 1,
        week: w,
        label: `Week ${w} · Day ${i + 1}`,
        title: d.title,
        estimated_minutes: dayMinutes(d.slots),
        exercises: d.slots.map((s, j) => ({ ...s, order: j + 1, name: nameOf(s.exercise_id), video_key: videoOf(s.exercise_id) })),
      });
    });
  }
  const perWeek = spec.week(1).length;
  const minutes = Math.round(days.reduce((sum, d) => sum + d.estimated_minutes, 0) / days.length);
  const slots = days.flatMap((d) => d.exercises);
  const unique = new Set(slots.map((s) => s.exercise_id));
  const withVideo = [...unique].filter((id) => videoOf(id));
  const exact = withVideo.filter((id) => (GRUNTZ_EXERCISES[id]?.video_match ?? 'exact') === 'exact');
  return {
    id: spec.id,
    kind: 'program',
    title: spec.title,
    description: spec.description,
    categories: spec.categories,
    summary: {
      main_goal: spec.goal, workout_type: spec.audience ? 'Tactical' : 'Running', level: spec.level, duration_weeks: spec.weeks,
      days_per_week: perWeek, session_minutes: minutes, session_minutes_min: Math.min(...days.map((d) => d.estimated_minutes)),
      session_minutes_max: Math.max(...days.map((d) => d.estimated_minutes)), equipment: spec.equipment, target_gender: 'Male & Female', supplements: [],
    },
    match: { goals: spec.goals, fitness_level: spec.level, days_per_week: perWeek, session_minutes: minutes, equipment_access: spec.access },
    stats: {
      days: days.length, exercises: unique.size, exercises_with_video: withVideo.length, exact_videos: exact.length,
      substituted_videos: withVideo.filter((id) => GRUNTZ_EXERCISES[id]?.video_match === 'substitute').length,
      similar_videos: withVideo.filter((id) => GRUNTZ_EXERCISES[id]?.video_match === 'similar').length,
      video_coverage: unique.size ? withVideo.length / unique.size : 0,
    },
    days,
    ...(spec.audience ? { audience: spec.audience } : {}),
  };
}

/** Linear ramp from `a` (week 1) to `b` (last build week), with every fourth week a lighter one. */
function ramp(w: number, weeks: number, a: number, b: number, taper = true) {
  const deload = w % 4 === 0 && w < weeks;
  const last = taper && w === weeks;
  const p = weeks <= 1 ? 1 : (Math.min(w, weeks - (taper ? 1 : 0)) - 1) / Math.max(1, weeks - 1 - (taper ? 1 : 0));
  const v = a + (b - a) * Math.min(1, p);
  return deload ? v * 0.8 : last ? v * 0.7 : v;
}

const warm = (): Slot => t('gz-heel-toe-walk', 1, 180, 0, 'Easy warm-up: walk, leg swings, arm circles');

// ─── Military plans ──────────────────────────────────────────────────────────────
const militaryPlans: PlanSpec[] = [
  {
    id: 'gz-ruck-march-prep', title: 'Ruck March Prep: 12 Miles', audience: 'military', categories: ['tactical', 'cardio'],
    goal: 'Military Prep', goals: ['Military Prep', 'Improve Endurance'], level: 'intermediate', weeks: 8, access: 'minimal',
    equipment: ['Ruck', 'Bodyweight'],
    description: 'Builds to a 12-mile ruck with 35 lb in under 3 hours, the EIB and EFMB foot march standard. Load and distance rise together, one long ruck a week, with strength for the legs and trunk. Check your unit\'s packing list and route before test day.',
    week: (w) => {
      const lb = Math.round(ramp(w, 8, 20, 40) / 5) * 5;
      const miles = Math.round(ramp(w, 8, 4, 10) * 2) / 2;
      return [
        day('Long ruck', Math.round(miles * 15) + 10, [warm(), t('gz-ruck', 1, min(miles * 15), 0, `${miles} miles at ${lb} lb. Aim for 15:00 per mile or faster. Check feet at the halfway point.`)]),
        day('Legs and trunk', 40, [warm(), r('dumbbell-step-up', 3, 12, 60, 'Each leg, holding the ruck or dumbbells'), r('walking-lunge', 3, 20, 60, '20 steps'), r('glute-bridge', 3, 15, 45), t('side-plank', 3, 40, 30, 'Each side'), t('farmers-carry', 3, 45, 60, 'Heavy, tall posture')]),
        day('Speed ruck and run', 45, [warm(), t('gz-ruck', 1, min(30), 0, `3 miles at ${Math.max(20, lb - 10)} lb, fast: 13:30 per mile or quicker`), t('gz-easy-run', 1, min(15), 0, 'Easy run without the ruck')]),
      ];
    },
  },
  {
    id: 'gz-two-mile-run', title: '2-Mile Run Improvement', audience: 'military', categories: ['tactical', 'cardio'],
    goal: 'Military Prep', goals: ['Military Prep', 'Improve Endurance'], level: 'intermediate', weeks: 8, access: 'none', equipment: ['Bodyweight'],
    description: 'Cuts your 2-mile time for the AFT, PFA and HPA. One interval day, one tempo day and one easy long run each week, with a time trial in weeks 4 and 8.',
    week: (w) => [
      day('Intervals', 40, [warm(), t('gz-run-intervals', Math.round(ramp(w, 8, 4, 8)), 100, 120, '400 m at goal 2-mile pace or a little faster. Walk or jog the rest.')]),
      day(w === 4 || w === 8 ? 'Time trial' : 'Tempo', 35, [warm(), w === 4 || w === 8
        ? t('gz-tempo-run', 1, min(16), 0, 'Timed 2-mile effort on a flat measured course. Log it on your Test tab.')
        : t('gz-tempo-run', 1, min(ramp(w, 8, 12, 22)), 0, 'Comfortably hard: you can say a few words, not a sentence')]),
      day('Easy long run', 45, [t('gz-long-run', 1, min(ramp(w, 8, 25, 45)), 0, 'Conversational pace'), t('plank', 3, 45, 30)]),
    ],
  },
  {
    id: 'gz-pull-up-builder', title: 'Pull-Up Builder', audience: 'military', categories: ['tactical', 'back'],
    goal: 'Military Prep', goals: ['Military Prep', 'Get Stronger'], level: 'beginner', weeks: 6, access: 'minimal', equipment: ['Pull-Up Bar', 'Bodyweight'],
    description: 'From your first pull-ups to the Marine PFT\'s upper range. Negatives and hangs build the base; ladders build volume. Retest max reps every two weeks.',
    week: (w) => [
      day('Strength', 30, [t('gz-dead-hang', 3, Math.round(ramp(w, 6, 20, 45, false)), 60), r('gz-negative-pull-up', 4, Math.round(ramp(w, 6, 3, 6, false)), 90, '5-second lower'), r('inverted-row', 3, 10, 60)]),
      day('Volume ladder', 30, [r('pull-up', Math.round(ramp(w, 6, 5, 10, false)), 3, 60, 'Ladder 1-2-3, repeat. Use a band if needed.'), r('inverted-row', 3, 12, 60)]),
      day(w % 2 === 0 ? 'Max test' : 'Grip and core', 25, w % 2 === 0
        ? [r('pull-up', 1, 1, 0, 'One max set, dead hang start, chin over the bar. Log it on your Test tab.', { measure: 'failure' }), r('chin-up', 3, 5, 90)]
        : [t('gz-dead-hang', 3, 40, 60), r('hanging-knee-raise', 3, 12, 45), r('chin-up', 3, 4, 90)]),
    ],
  },
  {
    id: 'gz-plank-endurance', title: 'Plank Endurance', audience: 'military', categories: ['tactical', 'abs'],
    goal: 'Military Prep', goals: ['Military Prep', 'Get Stronger'], level: 'beginner', weeks: 6, access: 'none', equipment: ['Bodyweight'],
    description: 'Lengthens your forearm plank for the AFT, PFT, PRT and Coast Guard PFT. Long holds two days a week and anti-rotation work on the third.',
    week: (w) => [
      day('Long holds', 20, [t('plank', 3, ramp(w, 6, 60, 150, false), 90, 'Straight line from head to heels; stop when your hips sag'), t('side-plank', 2, 40, 30, 'Each side')]),
      day('Core strength', 20, [r('dead-bug', 3, 12, 30), r('bird-dog', 3, 10, 30, 'Each side'), r('mountain-climber', 3, 30, 30), t('plank', 2, ramp(w, 6, 45, 90, false), 60)]),
      day(w % 2 === 0 ? 'Max hold' : 'Long holds', 15, w % 2 === 0
        ? [t('plank', 1, ramp(w, 6, 120, 240, false), 0, 'One max hold, as on test day. Log it on your Test tab.')]
        : [t('plank', 4, ramp(w, 6, 50, 120, false), 75)]),
    ],
  },
  {
    id: 'gz-hand-release-push-ups', title: 'Hand-Release Push-Up Builder', audience: 'military', categories: ['tactical', 'chest'],
    goal: 'Military Prep', goals: ['Military Prep', 'Get Stronger'], level: 'beginner', weeks: 6, access: 'none', equipment: ['Bodyweight'],
    description: 'More hand-release push-ups in 2 minutes for the AFT and the Air Force strength event. Chest to the floor, hands off, then press back up every rep.',
    week: (w) => [
      day('Volume', 25, [r('gz-hand-release-push-up', Math.round(ramp(w, 6, 5, 8, false)), Math.round(ramp(w, 6, 6, 14, false)), 60, 'Strict reps: chest to the floor, lift your hands, press up'), r('incline-push-up', 2, 15, 45)]),
      day('Pace sets', 25, [r('gz-hand-release-push-up', 6, Math.round(ramp(w, 6, 5, 10, false)), 30, '30 seconds of steady reps, 30 seconds rest: practise the 2-minute pace'), t('plank', 2, 60, 45)]),
      day(w % 2 === 0 ? '2-minute test' : 'Strength', 20, w % 2 === 0
        ? [r('gz-hand-release-push-up', 1, 1, 0, 'Max reps in 2 minutes. Log it on your Test tab.', { measure: 'amrap' })]
        : [r('push-up', 4, 10, 60, 'Slow 3-second lower'), r('inverted-row', 3, 12, 60, 'Under a sturdy table or low bar')]),
    ],
  },
  {
    id: 'gz-aft-prep', title: 'Army Fitness Test Prep', audience: 'military', categories: ['tactical', 'strength'],
    goal: 'Military Prep', goals: ['Military Prep', 'Get Stronger', 'Improve Endurance'], level: 'intermediate', weeks: 8, access: 'gym',
    equipment: ['Trap Bar', 'Sled', 'Kettlebells', 'Bodyweight'],
    description: 'All five AFT events: hex-bar deadlift, hand-release push-ups, sprint-drag-carry, plank and the 2-mile run. A mock test in weeks 4 and 8 shows where your points are.',
    week: (w) => w === 4 || w === 8
      ? [
        day('Mock AFT', 70, [warm(), r('trap-bar-deadlift', 2, 3, 180, 'Work up to a heavy 3 reps, as on test day'), r('gz-hand-release-push-up', 1, 1, 300, 'Max reps in 2 minutes', { measure: 'amrap' }), t('sled-drag', 1, 150, 300, 'Sprint-drag-carry: 5 × 50 m sprint, drag, lateral, carry, sprint'), t('plank', 1, 180, 300, 'Max hold'), t('gz-tempo-run', 1, min(16), 0, 'Timed 2 miles. Log every event on your Test tab.')]),
        day('Easy run', 30, [t('gz-easy-run', 1, min(25), 0, 'Recovery pace')]),
        day('Mobility and core', 25, [r('dead-bug', 3, 12, 30), r('bird-dog', 3, 10, 30), t('side-plank', 2, 40, 30)]),
        day('Light strength', 35, [r('trap-bar-deadlift', 3, 5, 120, 'Moderate weight, crisp reps'), r('push-up', 3, 12, 60), t('farmers-carry', 3, 30, 60)]),
      ]
      : [
        day('Deadlift and push', 55, [warm(), r('trap-bar-deadlift', 5, Math.round(ramp(w, 8, 5, 3, false)), 150, 'Heavy, perfect form. Add weight when all reps are clean.'), r('gz-hand-release-push-up', 4, 12, 60), r('kettlebell-swing', 3, 15, 60)]),
        day('Sprint-drag-carry', 45, [warm(), t('sprint', 6, 15, 60, '50 m sprints'), t('sled-drag', 4, 30, 90, '50 m backward drag'), t('farmers-carry', 4, 30, 60, '50 m with two 40 lb kettlebells'), r('bear-crawl', 3, 10, 45, 'Lateral shuffle drill, 10 steps each way')]),
        day('Intervals and core', 45, [warm(), t('gz-run-intervals', Math.round(ramp(w, 8, 4, 8)), 100, 120, '400 m at goal pace'), t('plank', 3, ramp(w, 8, 60, 150), 60)]),
        day('Long run', 40, [t('gz-long-run', 1, min(ramp(w, 8, 25, 40)), 0, 'Easy pace'), r('walking-lunge', 3, 20, 60)]),
      ],
  },
  {
    id: 'gz-army-cft-prep', title: 'Army Combat Field Test Prep', audience: 'military', categories: ['tactical', 'full-body'],
    goal: 'Military Prep', goals: ['Military Prep', 'Improve Endurance', 'Get Stronger'], level: 'intermediate', weeks: 8, access: 'gym',
    equipment: ['Sandbag', 'Water Cans or Dumbbells', 'Bodyweight'],
    description: 'Prep for the pass/fail Army Combat Field Test: 1-mile run, 30 dead-stop push-ups, 100 m sprint, 16 sandbag lifts (40 lb onto 65 in), 50 m water-can carry, movement drill and a final mile, all in 30 minutes. Diagnostic now, for record from April 2027. Use a sandbag and a chest-high platform, or dumbbells and a box.',
    week: (w) => [
      day('Lifts and carries', 45, [warm(), r('gz-sandbag-lift', 4, Math.round(ramp(w, 8, 8, 16)), 90, '40 lb onto a 65 in platform, or a high box'), t('gz-water-can-carry', 4, 40, 60, '50 m with two 40 lb loads'), r('gz-hand-release-push-up', 4, Math.round(ramp(w, 8, 10, 30)), 60, 'Dead-stop: chest down, hands release, press')]),
      day('Run and sprint', 40, [warm(), t('gz-tempo-run', 2, min(8), 180, '1 mile hard, twice'), t('sprint', 6, 18, 60, '100 m sprints')]),
      day(w % 2 === 0 ? 'Full simulation' : 'Circuit', 40, w % 2 === 0
        ? [warm(), t('gz-tempo-run', 1, min(9), 0, 'Mile 1'), r('gz-hand-release-push-up', 1, 30, 0), t('sprint', 1, 18, 0, '100 m'), r('gz-sandbag-lift', 1, 16, 0), t('gz-water-can-carry', 1, 40, 0), r('bear-crawl', 1, 10, 0, 'Movement drill'), t('gz-tempo-run', 1, min(9), 0, 'Final mile. Finish under 30 minutes total.')]
        : [r('burpee', 4, 10, 45), r('dumbbell-goblet-squat', 4, 12, 45), r('bear-crawl', 4, 10, 45), t('plank', 3, 60, 45)]),
      day('Easy run', 30, [t('gz-easy-run', 1, min(ramp(w, 8, 20, 35)), 0, 'Conversational pace')]),
    ],
  },
  {
    id: 'gz-navy-pst-prep', title: 'SEAL PST Prep', audience: 'military', categories: ['tactical', 'cardio'],
    goal: 'Military Prep', goals: ['Military Prep', 'Improve Endurance'], level: 'advanced', weeks: 10, access: 'minimal', equipment: ['Pool', 'Pull-Up Bar', 'Bodyweight'],
    description: 'Trains every Physical Screening Test event: 500 yd combat sidestroke, push-ups, curl-ups, pull-ups and the 1.5-mile run. Minimums are 12:30, 50, 50, 10 and 10:30; competitive scores are well beyond them, so set your Test tab targets high.',
    week: (w) => [
      day('Swim', 45, [t('gz-sidestroke', 1, min(ramp(w, 10, 15, 25)), 0, 'Continuous combat sidestroke, long glide'), t('gz-swim-intervals', Math.round(ramp(w, 10, 4, 8)), 120, 30, '100 yd at goal pace')]),
      day('Calisthenics', 40, [r('push-up', 5, Math.round(ramp(w, 10, 20, 40)), 60), r('crunch', 5, Math.round(ramp(w, 10, 20, 40)), 45, 'Curl-ups, 2-minute pace'), r('pull-up', 5, Math.round(ramp(w, 10, 5, 12)), 90, 'Dead hang, strict')]),
      day('Run', 40, [warm(), t('gz-run-intervals', Math.round(ramp(w, 10, 4, 6)), 210, 150, '800 m at goal 1.5-mile pace'), t('gz-easy-run', 1, min(10), 0)]),
      day(w % 3 === 0 ? 'Mock PST' : 'Swim technique', 50, w % 3 === 0
        ? [t('gz-sidestroke', 1, min(12), 600, '500 yd for time'), r('push-up', 1, 1, 120, '2 minutes max', { measure: 'amrap' }), r('crunch', 1, 1, 120, '2 minutes max', { measure: 'amrap' }), r('pull-up', 1, 1, 600, 'Max, no time limit', { measure: 'failure' }), t('gz-tempo-run', 1, min(11), 0, '1.5 miles for time. Log it on your Test tab.')]
        : [t('gz-swim-kick', 4, 60, 30), t('gz-swim', 1, min(20), 0, 'Easy freestyle')]),
      day('Long run', 50, [t('gz-long-run', 1, min(ramp(w, 10, 30, 50)), 0), r('flutter-kicks', 4, 30, 30)]),
    ],
  },
  {
    id: 'gz-marsoc-prep', title: 'MARSOC and Recon Prep', audience: 'military', categories: ['tactical', 'full-body'],
    goal: 'Military Prep', goals: ['Military Prep', 'Improve Endurance', 'Get Stronger'], level: 'advanced', weeks: 10, access: 'minimal', equipment: ['Pool', 'Ruck', 'Pull-Up Bar'],
    description: 'Builds the base for MARSOC Assessment and Selection and the Recon screener: a 1st Class PFT on the male chart, a 300 m swim in utilities, and long rucks. Confirm current standards with your recruiter or screening team.',
    week: (w) => {
      const lb = Math.round(ramp(w, 10, 35, 55) / 5) * 5;
      return [
        day('Ruck', 90, [warm(), t('gz-ruck', 1, min(ramp(w, 10, 60, 120)), 0, `${lb} lb, 15:00 per mile or faster, varied terrain`)]),
        day('PFT strength', 45, [r('pull-up', 6, Math.round(ramp(w, 10, 6, 14)), 90), t('plank', 3, ramp(w, 10, 120, 210), 90), r('gz-weighted-pull-up', 3, 5, 120)]),
        day('Swim', 45, [t('gz-swim', 1, min(ramp(w, 10, 12, 20)), 0, 'Continuous, then add utilities once you can swim 300 m easily'), t('gz-swim-intervals', 6, 90, 30, '50 m hard')]),
        day('Run', 45, [warm(), t('gz-run-intervals', 6, 210, 120, '800 m at 3-mile goal pace'), t('gz-easy-run', 1, min(10), 0)]),
        day('Long run and core', 55, [t('gz-long-run', 1, min(ramp(w, 10, 35, 55)), 0), r('flutter-kicks', 4, 30, 30), r('hanging-knee-raise', 3, 12, 45)]),
      ];
    },
  },
  {
    id: 'gz-af-special-warfare-prep', title: 'Air Force Special Warfare Prep', audience: 'military', categories: ['tactical', 'cardio'],
    goal: 'Military Prep', goals: ['Military Prep', 'Improve Endurance'], level: 'advanced', weeks: 10, access: 'minimal', equipment: ['Pool', 'Pull-Up Bar', 'Bodyweight'],
    description: 'For PJ, CCT, TACP and SR candidates preparing for the Initial Fitness Test: swimming, running, pull-ups, push-ups and sit-ups, plus underwater confidence work. Check current minimums with your recruiter.',
    week: (w) => [
      day('Swim', 50, [t('gz-swim', 1, min(ramp(w, 10, 15, 25)), 0, 'Freestyle or sidestroke, steady'), t('gz-swim-intervals', 6, 60, 60, '25 m underwater practice only with a trained spotter at the pool edge')]),
      day('Calisthenics', 40, [r('pull-up', 5, Math.round(ramp(w, 10, 6, 12)), 90), r('push-up', 5, Math.round(ramp(w, 10, 20, 40)), 60), r('crunch', 5, Math.round(ramp(w, 10, 20, 40)), 45, 'Sit-ups, 2-minute pace')]),
      day('Run', 45, [warm(), t('gz-run-intervals', 6, 210, 120, '800 m at 1.5-mile goal pace'), t('gz-easy-run', 1, min(10), 0)]),
      day('Long run', 50, [t('gz-long-run', 1, min(ramp(w, 10, 30, 50)), 0), t('plank', 3, 90, 60)]),
    ],
  },
  {
    id: 'gz-rescue-swimmer-prep', title: 'Coast Guard Rescue Swimmer Prep', audience: 'military', categories: ['tactical', 'cardio'],
    goal: 'Military Prep', goals: ['Military Prep', 'Improve Endurance'], level: 'advanced', weeks: 8, access: 'minimal', equipment: ['Pool', 'Pull-Up Bar', 'Bodyweight'],
    description: 'Prep for the Aviation Survival Technician (AST) fitness test: push-ups, sit-ups, pull-ups and chin-ups, a 12-minute swim, an underwater swim and a buddy tow. Underwater work only with a trained spotter.',
    week: (w) => [
      day('Swim endurance', 45, [t('gz-swim', 1, min(12), 300, '12-minute continuous swim, count your laps'), t('gz-swim-intervals', Math.round(ramp(w, 8, 4, 8)), 90, 30, '50 yd hard')]),
      day('Calisthenics', 40, [r('push-up', 4, Math.round(ramp(w, 8, 20, 50)), 60, '2-minute pace'), r('crunch', 4, Math.round(ramp(w, 8, 20, 50)), 45, 'Sit-ups'), r('pull-up', 4, Math.round(ramp(w, 8, 4, 8)), 90), r('chin-up', 4, Math.round(ramp(w, 8, 4, 8)), 90)]),
      day('Tow and kick', 40, [t('gz-swim-kick', 6, 60, 30, 'Kick with a board, then towing a partner in a controlled pool'), t('gz-sidestroke', 1, min(10), 0)]),
      day('Run', 35, [t('gz-easy-run', 1, min(ramp(w, 8, 20, 35)), 0)]),
    ],
  },
  {
    id: 'gz-boot-camp-prep', title: 'Boot Camp Prep', audience: 'military', categories: ['tactical', 'beginner'],
    goal: 'Military Prep', goals: ['Military Prep', 'Start Moving', 'Improve Endurance'], level: 'beginner', weeks: 8, access: 'none', equipment: ['Pull-Up Bar', 'Bodyweight'],
    description: 'For recruits and applicants before shipping: the Marine IST and Navy PST events, plus the running and bodyweight base every branch\'s boot camp expects. Ask your recruiter which initial test you will take.',
    week: (w) => [
      day('Run', 35, [warm(), w <= 2 ? t('gz-walk-run', 1, min(25), 0, 'Run 2 minutes, walk 1, repeat') : t('gz-easy-run', 1, min(ramp(w, 8, 15, 30)), 0, 'Steady pace you could hold a conversation at')]),
      day('Bodyweight strength', 35, [r('push-up', 4, Math.round(ramp(w, 8, 8, 25)), 60), r(w <= 3 ? 'gz-negative-pull-up' : 'pull-up', 4, Math.round(ramp(w, 8, 3, 8)), 90), r('bodyweight-squat', 3, 20, 45), t('plank', 3, ramp(w, 8, 40, 120), 45)]),
      day('Intervals', 30, [warm(), t('gz-run-intervals', Math.round(ramp(w, 8, 4, 8)), 100, 120, '400 m quick, walk 200 m')]),
      day(w % 4 === 0 ? 'Practice test' : 'Circuit', 30, w % 4 === 0
        ? [r('pull-up', 1, 1, 180, 'Max reps', { measure: 'failure' }), r('push-up', 1, 1, 180, 'Max in 2 minutes', { measure: 'amrap' }), t('plank', 1, 180, 300, 'Max hold'), t('gz-tempo-run', 1, min(13), 0, '1.5 miles for time')]
        : [r('burpee', 4, 10, 45), r('reverse-lunge-bw', 3, 20, 45), r('flutter-kicks', 3, 30, 30), r('mountain-climber', 3, 30, 30)]),
    ],
  },
  {
    id: 'gz-postpartum-return', title: 'Postpartum Return to Fitness', audience: 'military', categories: ['tactical', 'beginner', 'women'],
    goal: 'Military Prep', goals: ['Military Prep', 'Start Moving'], level: 'beginner', weeks: 12, access: 'none', equipment: ['Bodyweight'],
    description: 'A gradual 12-week return after childbirth, ahead of the DoD 12-month testing exemption ending. Start only once your provider clears you for exercise. Stop and check in with them if you have pain, leaking, heaviness or bleeding.',
    week: (w) => [
      day('Walk and breathe', 30, [t('gz-pelvic-floor', 1, 300, 0, 'Diaphragm breathing with a gentle core and pelvic floor lift'), w <= 6 ? t('gz-walk-run', 1, min(ramp(w, 12, 15, 30, false)), 0, 'Brisk walk') : t('gz-walk-run', 1, min(25), 0, 'Walk 4 minutes, jog 1, repeat if it feels good')]),
      day('Gentle strength', 30, [r('glute-bridge', 3, 12, 45), r('bird-dog', 3, 8, 30, 'Each side'), r(w <= 4 ? 'incline-push-up' : 'knee-push-up', 3, 10, 45), r('bodyweight-squat', 3, 12, 45), r('dead-bug', 2, 8, 30)]),
      day('Walk and core', 30, [t('gz-walk-run', 1, min(ramp(w, 12, 15, 30, false)), 0, w <= 8 ? 'Brisk walk' : 'Walk-jog'), t(w <= 6 ? 'side-plank' : 'plank', 2, ramp(w, 12, 15, 45, false), 45, 'Only if there is no doming along your midline')]),
    ],
  },
];

// ─── Running plans for everyone ──────────────────────────────────────────────────
const runningPlans: PlanSpec[] = [
  {
    id: 'gz-couch-to-5k', title: 'Couch to 5K', categories: ['cardio', 'beginner'], goal: 'Improve Endurance',
    goals: ['Improve Endurance', 'Start Moving', 'Lose Fat'], level: 'beginner', weeks: 8, access: 'none', equipment: ['Bodyweight'],
    description: 'From walking to running 5 km without stopping in eight weeks. Three sessions a week of walk-run intervals that slowly become all running.',
    week: (w) => {
      const run = [1, 2, 3, 5, 8, 12, 20, 30][w - 1];
      const note = w === 8 ? 'Run 30 minutes without stopping, about 5 km' : `Run ${run} min, walk ${Math.max(1, 4 - Math.floor(w / 2))} min, repeat for the time`;
      return [1, 2, 3].map((i) => day(i === 3 && w === 8 ? '5K run' : 'Walk-run', 35, [warm(), t(w >= 7 ? 'gz-easy-run' : 'gz-walk-run', 1, min(30), 0, note)]));
    },
  },
  {
    id: 'gz-10k-builder', title: '10K Builder', categories: ['cardio'], goal: 'Improve Endurance',
    goals: ['Improve Endurance', 'Lose Fat'], level: 'intermediate', weeks: 8, access: 'none', equipment: ['Bodyweight'],
    description: 'For runners who can run 5 km and want a strong 10 km. Easy runs, one quality session and a long run each week, with a lighter week 4 and a taper into race week.',
    week: (w) => [
      day('Easy run', 35, [t('gz-easy-run', 1, min(ramp(w, 8, 25, 35)), 0, 'Conversational pace')]),
      day(w % 2 ? 'Intervals' : 'Tempo', 40, [warm(), w % 2 ? t('gz-run-intervals', Math.round(ramp(w, 8, 4, 7)), 210, 120, '800 m at 5K pace') : t('gz-tempo-run', 1, min(ramp(w, 8, 15, 25)), 0, 'Comfortably hard')]),
      day('Easy run and strength', 40, [t('gz-easy-run', 1, min(25), 0), r('reverse-lunge-bw', 3, 16, 45), r('glute-bridge', 3, 15, 45), t('plank', 3, 45, 30)]),
      day(w === 8 ? '10K race' : 'Long run', 70, [t(w === 8 ? 'gz-tempo-run' : 'gz-long-run', 1, min(w === 8 ? 55 : ramp(w, 8, 40, 70)), 0, w === 8 ? 'Race day: start controlled, finish strong' : 'Easy, steady')]),
    ],
  },
  {
    id: 'gz-half-marathon', title: 'Half Marathon Plan', categories: ['cardio'], goal: 'Improve Endurance',
    goals: ['Improve Endurance'], level: 'intermediate', weeks: 12, access: 'none', equipment: ['Bodyweight'],
    description: 'Twelve weeks to a confident 21.1 km. Long runs build to about two hours, one quality run a week, strength work to stay healthy, and a two-week taper.',
    week: (w) => {
      const taper = w >= 11;
      const long = taper ? (w === 11 ? 70 : 130) : ramp(w, 10, 50, 120, false);
      return [
        day('Easy run', 40, [t('gz-easy-run', 1, min(taper ? 30 : ramp(w, 12, 30, 45)), 0, 'Conversational pace')]),
        day(w % 2 ? 'Intervals' : 'Tempo', 50, [warm(), w % 2 ? t('gz-run-intervals', taper ? 4 : Math.round(ramp(w, 12, 4, 8)), 270, 120, '1 km at 10K pace') : t('gz-tempo-run', 1, min(taper ? 15 : ramp(w, 12, 20, 35)), 0, 'Half marathon effort')]),
        day('Easy run and strength', 45, [t('gz-easy-run', 1, min(30), 0), r('reverse-lunge-bw', 3, 10, 45, 'Each leg'), r('glute-bridge', 3, 15, 45), t('side-plank', 2, 40, 30)]),
        day(w === 12 ? 'Race day' : 'Long run', Math.round(long) + 5, [t(w === 12 ? 'gz-tempo-run' : 'gz-long-run', 1, min(long), 0, w === 12 ? '21.1 km: even pace, fuel every 40 minutes' : 'Slow and steady; practise your race fuel')]),
      ];
    },
  },
];

/** Plans that are only ever chosen, never suggested: a recommendation would presume too much. */
export const BROWSE_ONLY_PLAN_IDS = new Set(['gz-postpartum-return']);

export const GRUNTZ_PLANS: WorkoutPlan[] = [...militaryPlans, ...runningPlans].map(build);

/** The Tactical category for the plan browser; military athletes only. */
export const TACTICAL_CATEGORY = { id: 'tactical', name: 'Tactical & Test Prep', plan_ids: militaryPlans.map((p) => p.id) };
