import { BRANCHES, type Award, type Branch } from './types';
import { awards as army } from './reference/awards/army';
import { awards as marines } from './reference/awards/marine-corps';
import { awards as navy } from './reference/awards/navy';
import { awards as airForce } from './reference/awards/air-force';
import { awards as spaceForce } from './reference/awards/space-force';
import { medals, type Medal } from './reference/medals';

/** Where a medal sits in each branch's order of wear, from reference/awards/*.ts. */
const LISTS: [Branch, Award[]][] = [['army', army], ['marine-corps', marines], ['navy', navy], ['air-force', airForce], ['space-force', spaceForce]];
const sorted = LISTS.map(([b, l]) => [b, [...l].sort((a, z) => a.order - z.order)] as const);

/**
 * The medal page for an award on one branch's list. The plain name "Distinguished Service
 * Medal" means a different medal on each list, so only the Army's is linked.
 */
export function awardHref(branch: Branch, name: string): string | null {
  if (name === 'Distinguished Service Medal') return branch === 'army' ? '/reference/medals/army-distinguished-service-medal/' : null;
  const m = medals.find((x) => x.awardNames.includes(name));
  return m ? `/reference/medals/${m.slug}/` : null;
}

export interface Place { branch: Branch; short: string; place: number; total: number; above: { name: string; href: string | null } | null; below: { name: string; href: string | null } | null }

export function medalPlaces(m: Medal): Place[] {
  return sorted.flatMap(([branch, list]) => {
    if (!m.branches.includes(branch)) return [];
    const i = list.findIndex((a) => m.awardNames.includes(a.name) || (m.slug === 'army-distinguished-service-medal' && branch === 'army' && a.name === 'Distinguished Service Medal'));
    if (i < 0) return [];
    const at = (k: number) => (list[k] ? { name: list[k].name, href: awardHref(branch, list[k].name) } : null);
    return [{ branch, short: BRANCHES.find((b) => b.id === branch)!.short, place: i + 1, total: list.length, above: at(i - 1), below: at(i + 1) }];
  });
}
