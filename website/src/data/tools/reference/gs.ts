import type { Provenance } from '../types';

/**
 * Military grade to civilian GS grade, copied from an archived 2004 Marine Corps civilian
 * personnel page. That page says the table exists for Geneva Convention purposes only.
 */
export const gsRows: { grade: string; gs: string }[] = [
  { grade: 'E-1', gs: 'GS-1 or GS-2' }, { grade: 'E-2', gs: 'GS-2 or GS-3' }, { grade: 'E-3', gs: 'GS-3' }, { grade: 'E-4', gs: 'GS-4' },
  { grade: 'E-5', gs: 'GS-5' }, { grade: 'E-6', gs: 'GS-5' }, { grade: 'E-7', gs: 'GS-6' }, { grade: 'E-8', gs: 'GS-6' }, { grade: 'E-9', gs: 'GS-6' },
  { grade: 'W-1', gs: 'GS-7' }, { grade: 'W-2', gs: 'GS-7' }, { grade: 'W-3', gs: 'GS-8' }, { grade: 'W-4', gs: 'GS-8' },
  { grade: 'O-1', gs: 'GS-7' }, { grade: 'O-2', gs: 'GS-9' }, { grade: 'O-3', gs: 'GS-10 or GS-11' }, { grade: 'O-4', gs: 'GS-12' }, { grade: 'O-5', gs: 'GS-13 or GS-14' }, { grade: 'O-6', gs: 'GS-15' },
  { grade: 'O-7', gs: 'SES' }, { grade: 'O-8', gs: 'SES' }, { grade: 'O-9', gs: 'SES' }, { grade: 'O-10', gs: 'SES' },
];

export const gsProvenance: Provenance = {
  verified: '2026-11-30',
  sources: [{ label: 'U.S. Marine Corps, Rank Equivalencies (2004, archived by the National Archives)', url: 'https://webharvest.gov/peth04/20041014234537/https://lnweb1.manpower.usmc.mil/CCLD/working/working_usmc_rank_equivalencies.htm' }],
  notes: 'The source says the table is based on relationships set up for Geneva Convention purposes only, and that regulations give no specific direct equivalents except at the SES and flag officer level. It does not list W-5.',
  unverified: ['Compare with the current table in DoDI 1000.01.'],
};
