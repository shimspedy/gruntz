import { libraryHas, libraryName, equipmentAllows, isDumbbellLift, machineAllows } from './library.js';

// A catalogue exercise the person's equipment does not reach, and that was not in the library
// slice they were offered (which already pins what they train). The prompt says "their
// equipment"; a model that names a leverage machine anyway is told so on the repair round
// instead of the plan arriving with a machine they do not own.
// Someone who owns no dumbbells (ctx.noDumbbells) is held to it even with no equipment stated, and
// so is a gym that lists its machines (ctx.machines, library.js gymMachines).
const offEquipment = (ctx, id) => libraryHas(id) && !(ctx.offered && ctx.offered.has(id))
  && ((!!ctx.equipment?.length && !equipmentAllows(ctx.equipment, id)) || (ctx.noDumbbells === true && isDumbbellLift(id))
    || !machineAllows(ctx.machines, id));
const OFF_EQUIPMENT = (where, id) => `${where} "${id}" needs equipment the user does not have — use an exercise from the library provided in the payload`;

// The closed list (FR-23 / C3). Adding a member here is a deliberate act with an apply
// implementation on the client to match; there is no default case anywhere.
export const CHANGE_TYPES = [
  'add-exercise', 'remove-exercise', 'swap-exercise',
  'sets', 'reps', 'repsMin', 'repsMax', 'sec', 'cardio',
  'reorder', 'superset',
  'routine-prog', 'exercise-prog', 'inc',
  'add-routine', 'remove-routine', 'rename-routine',
  'week',
  // v1.4.5: how an exercise warms up, and a multi-week programme (frontend lib/programmes.js).
  'warmup', 'programme'
];
export const WARMUP_MODES = ['auto', 'own', 'none'];
const MAX_PROGRAMME_WEEKS = 16;
const MAX_WEEK_TARGETS = 24;
const halfStep = v => Math.round(v * 2) / 2;
const POLICIES = ['off', 'linear', 'greyskull', 'double', 'steady', 'triple', 'undulating', 'density', 'ladder', 'time'];
const MODES = ['reps', 'time', 'cardio'];
const MAX_INC = 50;
// A prescription, not a world record. Anything past this is a model slip or a hostile answer,
// and either way it reaches the plan, the progression engine and a printed line reading "∞ kg".
const MAX_WEIGHT = 1000;
const MAX_SPEED = 60;
// Ids that are object keys downstream (exIdMap/ridMap in plan-share.js). Assigning to them is
// silently ignored and reading them back yields Object.prototype, which persists into state as
// {} — a scheduled day that is forever rest, or an exercise that is forever "Unknown".
const RESERVED_IDS = ['__proto__', 'constructor', 'prototype'];
const safeId = v => isStr(v) && !RESERVED_IDS.includes(v);
const MAX_CHANGES = 25;
const MAX_ROUTINES = 7;
const MAX_EX_PER_ROUTINE = 20;

const isStr = v => typeof v === 'string' && v.trim().length > 0;
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const clampStr = (v, n) => String(v == null ? '' : v).slice(0, n);
// Prose over the limit (a why, a summary, a note): cut at the last sentence (failing that, word) boundary and mark the cut with
// an ellipsis, so the lifter never reads a coach's text that stops mid-word.
const clampText = (v, n) => {
  const s = String(v == null ? '' : v);
  if (s.length <= n) return s;
  const head = s.slice(0, n - 1);
  const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '), head.lastIndexOf('\n'));
  if (sentence > n * 0.6) return head.slice(0, sentence + 1).trimEnd();
  const space = head.lastIndexOf(' ');
  return (space > n * 0.6 ? head.slice(0, space) : head).trimEnd() + '…';
};
// Ids and names keep the plain cut: an id must never grow an ellipsis.

/* Catalogue ids are zero-padded strings ("0024"), and a model that met an id as "0024" in the
 * payload routinely re-serializes it as a JSON number (24) or an unpadded string ("24") — to a
 * language model the quotes and the zeros carry no meaning. Both forms used to fail the
 * exact-match checks below, and the single repair round was spent re-sending the same number
 * (temperature 0), so the job failed whatever the model. The numeric forms are read as the
 * padded id they mean; anything else is judged exactly as it arrived. */
const asLibraryId = v => {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0) v = String(v);
  return typeof v === 'string' && /^\d{1,5}$/.test(v) ? v.padStart(4, '0') : v;
};
// An id that already resolves as sent keeps its identity — the padded reading is only the
// fallback, so a custom exercise someone really did call "24" is never rewritten to "0024".
const resolveExId = (id, has) => (typeof id === 'string' && has(id) ? id : asLibraryId(id));
/* The old "must be an exercise id from the library" said nothing about what arrived, and the
   repair round cannot fix what it cannot see — a model that sent 24 for "0024" sent 24 again.
   Name the received value and the exact-copy rule. */
const BAD_EX_ID = (where, id) =>
  `${where} ${JSON.stringify(id) ?? 'was missing'} is not an exercise id from the library — `
  + `copy an id exactly as it appears in the library array, leading zeros included ("0024", not 24)`;
// A custom exercise exists only in this profile's state, so the catalogue cannot resolve it.
// The plan resolves it through the profile's customEx; a proposal names it through the names
// the library slice already carried (ctx.customNames, set by the pipeline).
const nameOf = (id, ctx) => libraryName(id) || (ctx?.customNames instanceof Map ? ctx.customNames.get(id) : null) || null;
// The minutes and pace of a cardio exercise a review adds, in the bounds the 'cardio' change
// holds them to. Without them the app fell back to 20 min at 8 km/h whatever was shown (#640).
const cardioTarget = e => (e.mode !== 'cardio' ? {} : {
  ...(isInt(e.min, 1, 180) ? { min: e.min } : {}),
  ...(isNum(e.speed) && e.speed > 0 && e.speed <= MAX_SPEED ? { speed: e.speed } : {})
});
// Routine icons: an icon key the app knows or a legacy emoji, never free text (#311).

/* ---------- the two v1.2.4 flags, enforced rather than merely accepted ----------
   `prompts/common.md` tells the model that unilateral work is prescribed as the total across
   both sides and therefore steps in twos, and that a rep ceiling is what turns "+1 rep
   forever" into "add a set". A prompt that asks is not a guarantee; these are the two rules
   from it that have a single right answer, so they are checked here and the repair round gets
   a chance to fix them. Everything else in that file is coaching judgement and stays advisory. */
// #313: the review prompt now states this rule, and the message names it, the offending id and
// what to do instead — a bare "is already in routine" left a temperature-0 model nothing to
// act on, and it replayed the same answer in its one repair round.
const ALREADY_IN = (where, c, routine) =>
  `${where} (${c.type}) brings in after.id "${(c.after || {}).id}", which is already in routine "${routine.name}" `
  + `(routineId "${routine.id}") — a swap-exercise or add-exercise must bring in an exercise that routine does not have yet. `
  + `Its exercises now are: ${exIdsOf(routine)}. Pick a different library id, or leave this change out`;
const exIdsOf = routine => (routine.ex || []).map(e => `"${e.id}"`).join(', ') || '(none)';
const ODD_PER_SIDE = where =>
  `${where} is a per-side exercise, so reps are the total across both sides and must be an even number`;
// The longest plan note the Coach may write on an exercise: a cue or two, not an essay.
export const NOTE_TIP_MAX = 300;
export const MAX_COACH_BACKUPS = 3;
function backupsOf(list, selfId, ctx) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    if (!isStr(raw) && !(typeof raw === 'number' && Number.isInteger(raw))) continue;
    const id = libraryHas(raw) ? raw : asLibraryId(raw);
    if (!libraryHas(id) || id === selfId || out.includes(id) || offEquipment(ctx, id)) continue;
    out.push(id);
    if (out.length >= MAX_COACH_BACKUPS) break;
  }
  return out;
}

const INVERTED_RANGE = where =>
  `${where} sets a rep ceiling below its own floor — repsMax must be at least repsMin`;

export {
  offEquipment, OFF_EQUIPMENT, MAX_PROGRAMME_WEEKS, MAX_WEEK_TARGETS, halfStep, POLICIES, MODES,
  MAX_INC, MAX_WEIGHT, MAX_SPEED, safeId, MAX_CHANGES, MAX_ROUTINES, MAX_EX_PER_ROUTINE, isStr,
  isNum, isInt, clampStr, clampText, asLibraryId, resolveExId, BAD_EX_ID, nameOf, cardioTarget,
  ALREADY_IN, exIdsOf, ODD_PER_SIDE, backupsOf, INVERTED_RANGE,
};
