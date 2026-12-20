// The published plans retain the original training targets. Media, muscles and equipment
// are resolved from the checked exercise catalogue using the video's stable ID.
import collection from './gruntz-routines.json' with { type: 'json' };
import { LIB_BY_ID } from './library.js';

const goals = {
  'Build Muscle': 'muscle', 'Increase Strength': 'strength', 'Lose Fat': 'fatloss',
  'Increase Endurance': 'endurance', 'General Fitness': 'general', 'Sports Performance': 'general'
};

function labelFor(p) {
  let target;
  if (p.rep_scheme) {
    let label = p.rep_scheme.join(' · ') + ' reps' + (p.per_side ? ' per side' : '');
    if (p.measure === 'amrap' || p.measure === 'failure') label += ' · ' + (p.measure === 'amrap' ? 'AMRAP' : 'to failure');
    if (p.duration_seconds) label += ' · ' + p.duration_seconds + ' s window';
    return label;
  }
  if (p.measure === 'distance') {
    target = p.distance_meters ? p.distance_meters + ' m' : p.duration_seconds ? p.duration_seconds + ' s' : 'open distance';
  } else if (p.measure === 'time') {
    target = p.duration_seconds + ' s';
  } else if (p.measure === 'amrap' || p.measure === 'failure') {
    target = p.measure === 'amrap' ? 'AMRAP' : 'to failure';
    if (p.duration_seconds) target += ' in ' + p.duration_seconds + ' s';
  } else if (p.total_reps) {
    return p.reps + ' total reps across ' + p.sets + ' sets' + (p.per_side ? ' per side' : '');
  } else {
    target = (p.reps_min && p.reps_max && p.reps_min !== p.reps_max ? p.reps_min + '–' + p.reps_max : p.reps) + ' reps';
  }
  return p.sets + ' × ' + target + (p.per_side ? ' per side' : '');
}

function trainingSlot(p) {
  const movement = collection.movements[p.movement];
  const sideMultiplier = p.per_side ? 2 : 1;
  const originalName = p.originalName || movement.name;
  const isAlternative = movement.kind === 'alternative';
  const cfg = { id: movement.id, sets: p.sets };
  if (p.per_side) cfg.side = true;
  if (p.warmup_sets) cfg.warmupSets = p.warmup_sets;
  if (p.superset_group) { cfg.sg = p.superset_group; cfg.sgName = p.superset_group; }
  if (p.rest_seconds === 0) cfg.restOff = true;
  else if (p.rest_seconds > 0) cfg.restSec = p.rest_seconds;

  if (p.rep_scheme) {
    cfg.mode = 'reps';
    cfg.pyramid = p.rep_scheme.map(rep => rep * sideMultiplier);
    cfg.reps = cfg.pyramid[0];
    if (p.measure === 'amrap' && /final set|last set/i.test(p.notes || '')) cfg.lastToFailure = true;
  } else if (p.measure === 'distance' && (p.distance_meters || !p.duration_seconds)) {
    cfg.mode = 'distance';
    if (p.distance_meters) cfg.m = p.distance_meters;
    else cfg.openDistance = true;
  } else if (p.duration_seconds && (p.measure === 'distance' || p.measure === 'time')) {
    cfg.mode = 'time'; cfg.sec = p.duration_seconds;
  } else if (p.measure === 'amrap' || p.measure === 'failure') {
    cfg.mode = 'reps'; cfg.pyramid = Array(p.sets).fill('max');
  } else {
    cfg.mode = 'reps';
    cfg.reps = (p.reps_max || p.reps) * sideMultiplier;
    if (p.reps_min && p.reps_max && p.reps_min !== p.reps_max) {
      cfg.repsMin = p.reps_min * sideMultiplier;
      cfg.repsMax = p.reps_max * sideMultiplier;
    }
    if (p.total_reps) {
      // Seed an even distribution for logging. The note states the source's aggregate target.
      cfg.pyramid = Array.from({ length:p.sets }, (_,i) =>
        (Math.floor(p.reps / p.sets) + (i < p.reps % p.sets ? 1 : 0)) * sideMultiplier);
      cfg.reps = cfg.pyramid[0];
      delete cfg.repsMin; delete cfg.repsMax;
    }
  }
  const prescriptionLabel = labelFor(p);
  const notes = [];
  if (isAlternative) notes.push('Alternative for ' + originalName + '.');
  if (p.total_reps || p.measure === 'failure' || p.measure === 'amrap' || cfg.openDistance) notes.push(prescriptionLabel + '.');
  if (p.notes) notes.push((isAlternative ? 'Original exercise note: ' : '') + p.notes);
  if (p.defaults_applied?.length) notes.push('Template defaults: ' + p.defaults_applied.join(', ') + '.');
  if (p.progression) notes.push('Source progression: ' + p.progression);
  if (notes.length) cfg.note = notes.join(' ');
  return { ...cfg, rest: p.rest_seconds, prescriptionLabel, ...(isAlternative ? {substitutionFor:originalName} : {}) };
}

function materializeSessions(program) {
  return program.sessions.map(session => ({
    name: [session.label, session.title].filter(Boolean).join(' · '),
    week: session.week, estimatedMinutes:session.estimatedMinutes,
    exercises:session.exercises.map(trainingSlot)
  }));
}

export const gruntzRoutines = collection.plans.map(program => {
  let sessions;
  const idSet = new Set(program.sessions.flatMap(day => day.exercises.map(slot => collection.movements[slot.movement].id)));
  const equipment = [...new Set([...idSet].map(id => LIB_BY_ID.get(id)?.eq).filter(eq => eq && eq !== 'body weight'))].sort();
  const estimates = program.sessions.map(s => s.estimatedMinutes).filter(n => Number.isFinite(n) && n > 0);
  return {
    id:'gruntz/' + program.slug, source:'gruntz', title:program.title, kind:program.kind,
    description:program.description, goal:goals[program.goal] || null, level:program.level,
    split:program.split, days:program.daysPerWeek, duration:program.minutes ||
      (estimates.length ? Math.round(estimates.reduce((sum,n) => sum+n,0)/estimates.length) : null),
    durationWeeks:program.durationWeeks, categories:program.categories, language:'en',
    equipment, equipmentKeys:program.equipmentKeys,
    get sessions() { return sessions || (sessions=materializeSessions(program)); }
  };
});

export function gruntzBundle(plan) {
  const routines = plan.sessions.map((day, index) => ({
    id:'r'+index, name:day.name, emoji:'figureStrength',
    ex:day.exercises.map(({prescriptionLabel, substitutionFor, rest, ...cfg}) => ({...cfg}))
  }));
  // Source days are ordinal. A sequence lets the user start on any weekday and retains
  // sessions labelled with a later week, phase or alternative schedule.
  return {
    mixit_plan:1, name:plan.title, summary:plan.description || '', routines, week:{},
    programme_fmt:1, programmes:[{name:plan.title, sequence:routines.map(r => r.id), weeks:[{}]}]
  };
}
