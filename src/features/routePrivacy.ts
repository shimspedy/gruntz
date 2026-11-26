import type { RoutePoint } from '../types/activity';

/**
 * Location privacy for saved routes.
 *
 * Fitness maps have exposed bases, ships and homes (Strava's heatmap in 2018, a carrier's
 * position in 2026). Gruntz never publishes routes, but a saved route still leaves the
 * phone in a Health export or a backup. So before a route is kept:
 *  - trimming drops the first and last stretch, so where a run starts and ends (a home,
 *    a barracks, a ship) is not on it;
 *  - deployed mode keeps no route at all. Distance, time and pace are already in the
 *    activity summary and are unaffected.
 */
export const TRIM_METERS = 200;

const EARTH_M = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

export function metersBetween(a: Pick<RoutePoint, 'latitude' | 'longitude'>, b: Pick<RoutePoint, 'latitude' | 'longitude'>): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Removes every point within `meters` of the start from the front of the route, and
 * every point within `meters` of the finish from the back. A loop that never leaves
 * that radius is dropped entirely.
 */
export function trimRouteEnds(route: RoutePoint[], meters = TRIM_METERS): RoutePoint[] {
  if (route.length < 2) return [];
  const start = route[0];
  const end = route[route.length - 1];
  let from = 0;
  while (from < route.length && metersBetween(start, route[from]) < meters) from += 1;
  let to = route.length - 1;
  while (to >= from && metersBetween(end, route[to]) < meters) to -= 1;
  return from <= to ? route.slice(from, to + 1) : [];
}

export function applyRoutePrivacy(route: RoutePoint[] | undefined, prefs: { deployedMode: boolean; trimRouteEnds: boolean }): RoutePoint[] | undefined {
  if (!route?.length) return route;
  if (prefs.deployedMode) return undefined;
  if (!prefs.trimRouteEnds) return route;
  const trimmed = trimRouteEnds(route);
  return trimmed.length ? trimmed : undefined;
}
