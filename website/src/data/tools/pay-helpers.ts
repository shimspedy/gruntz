import { pay2026, payNotes2026, paySteps } from './reference/pay';

export { paySteps };
import { ranks } from './reference/ranks';
import type { Rank, RankDetail } from './types';

/** Basic pay lookups shared by the pay pages. All numbers come from reference/pay.ts. */
export const payTable = pay2026;
export const money = (n: number, digits = 2) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });
export const yearsLabel = (k: string) => (k === 'under2' ? '2 or less' : `Over ${k}`);
/** One drill period pays one-thirtieth of monthly basic pay (37 U.S.C. 206). */
export const drill = (monthly: number) => Math.round((monthly / 30) * 100) / 100;

/** One-of-a-kind posts (paid a flat rate) and historical five-star grades. */
export const isBillet = (r: Rank) => r.grade === 'O-11' || /advisor billet|historical|five-star/i.test(r.note ?? '');
/** Pay steps for display: once pay stops rising, the last step reads 'Over 12 and up'. */
export const payRows = (grade: string) => {
  const all = paySteps(grade);
  const last = all.findIndex((s, i) => all.slice(i).every((x) => x[1] === s[1]));
  return all.slice(0, last + 1).map(([k, monthly], i) => ({ label: i === last && last < all.length - 1 ? `${yearsLabel(k)} and up` : yearsLabel(k), monthly }));
};
export const flatAdvisorPay = payNotes2026.seniorEnlistedAdvisor;

const detailMods = import.meta.glob<{ rankDetails?: RankDetail[] }>('./reference/rank-details/*.ts', { eager: true });
const details = Object.values(detailMods).flatMap((m) => m.rankDetails ?? []);
export const detailOf = (r: Rank) => details.find((d) => d.branch === r.branch && d.abbr === r.abbr);
export const rankHref = (r: Rank) => { const d = detailOf(r); return d ? `/reference/ranks/${r.branch}/${d.slug}/` : `/reference/ranks/${r.branch}/`; };
/** Ranks with a pay page: they have their own rank page and a normal row on the chart. */
export const paidRanks = ranks.filter((r) => !isBillet(r) && detailOf(r) && paySteps(r.grade).length);
export const payHref = (r: Rank) => (paidRanks.includes(r) ? `/reference/ranks/${r.branch}/${detailOf(r)!.slug}/pay/` : null);
export const rankOrder = (r: Rank) => ({ enlisted: 0, warrant: 1, officer: 2 })[r.category] * 100 + Number(r.grade.split('-')[1]);
