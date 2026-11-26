import type { UserProfile } from '../types';

/**
 * Who gets the military side of Gruntz.
 *
 * Military athletes (serving, Guard/Reserve, ROTC, veterans, and recruits or anyone
 * preparing to join through the Military Prep goal) get every training tool: the Test
 * tab, scoring, body composition, the run/ruck tracker, Raider and Recon, and the
 * ruck and swim cards. Civilians get the gym: workouts, plans and Base Camp.
 *
 * The goal used to be the only signal, so a serving member who skipped that chip saw
 * the civilian app. Status now counts too.
 */
export function isMilitaryProfile(profile: Pick<UserProfile, 'goals' | 'service_status'> | null | undefined): boolean {
  if (!profile) return false;
  if (profile.goals?.includes('Military Prep')) return true;
  return !!profile.service_status && profile.service_status !== 'civilian';
}

/** Built-in programs that need military gear and pipelines (pool, ruck, sled, PFT). */
export const MILITARY_PROGRAM_IDS = ['raider', 'recon'] as const;
