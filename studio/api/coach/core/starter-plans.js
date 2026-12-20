// The chooser, demo history and Coach share the eight starter plans in the offline routine library.
import library from './offline-routines.json' with { type: 'json' };

export const STARTER_PLANS = Object.fromEntries(
  library.filter(p => p.id.startsWith('starter/')).map(plan => [
    plan.id.slice('starter/'.length),
    {
      routines: plan.sessions.map(({ key, name, glyph, exercises }) => [
        key, name, glyph, exercises.map(e =>
          e.sec ? [e.id, e.sets, e.sec, 'time'] : [e.id, e.sets, e.reps]
        ),
      ]),
      schedule: plan.schedule.map(([day, i]) => [day, plan.sessions[i].key]),
    },
  ])
);

export const AWAY_PLANS = ['home-bw', 'dumbbells', 'bands', 'hotel'];
