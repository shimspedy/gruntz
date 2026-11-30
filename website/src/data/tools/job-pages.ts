import type { Branch, Job, Source } from './types';
import { jobs as army } from './reference/jobs/army';
import { jobs as marines } from './reference/jobs/marine-corps';
import { jobs as navy } from './reference/jobs/navy';
import { jobs as airForce } from './reference/jobs/air-force';
import { jobs as spaceForce } from './reference/jobs/space-force';
import { jobs as coastGuard } from './reference/jobs/coast-guard';
import { details as armyDetails } from './reference/job-details/army';
import { details as marineDetails } from './reference/job-details/marine-corps';
import { details as navyDetails } from './reference/job-details/navy';
import { details as airForceDetails } from './reference/job-details/air-force';
import { details as spaceForceDetails } from './reference/job-details/space-force';
import { details as coastGuardDetails } from './reference/job-details/coast-guard';
import { jobMore } from './reference/job-more';
import { armyJobSummaries } from './reference/army-job-summaries';

/**
 * Which jobs have their own page, at what address, and where each write-up came from.
 *
 * Always look a job up by category AND code. Some codes mean two different jobs (Army
 * 15B is an enlisted repairer and an officer specialty), so the code alone is not enough.
 * Jobs with no code (Coast Guard officers) have no page: they would all share one key.
 */
export interface JobFacts { score?: string; demands?: string; profile?: string; color?: string }
export interface JobDetail {
  summary: string;
  duties: string[];
  /** 'army-10c' | 'army-3' | 'dafecd' | 'dafocd' | 'navmc': the current manual. 'earlier': older reference material. */
  src: JobSource;
  /** Requirements copied by script from DA Pam 611-21. Never written by hand. */
  facts?: JobFacts;
}
/** Marine facts copied from NAVMC 1200.1M. */
export interface MosFacts {
  type: string;
  /** Highest to lowest, as printed: 'Sgt to Pvt'. */
  grades?: string;
  /** Primary MOSs a Marine needs first (necessary MOSs only). */
  needs?: string[];
  /** Any one of these scores qualifies. */
  score?: [area: string, min: number][];
  clearance?: string;
  citizen?: boolean;
  color?: boolean;
  /** Initial Strength Test for combat arms programs, and MOS Classification Standards. */
  ist?: boolean;
  mcs?: boolean;
  /** Standards this MOS's own entry requires although the manual's list of MOSs leaves it out. */
  entry?: ('ist' | 'mcs')[];
  /** A later message changed this MOS and its text is not in our data yet. Hide the old rules. */
  changed?: string;
  /** The message whose changes these facts already include. */
  updated?: string;
}
/** Extra page content. See reference/job-more.ts for where each part comes from. */
export interface JobMore {
  levels?: { level: number; text: string }[];
  know?: string;
  path?: string;
  opat?: { jump: number; throw: number; deadlift: number; run: number };
  asi?: [code: string, name: string][];
  school?: string;
  clearance?: string;
  ladder?: [code: string, name: string][];
  civilian?: [soc: string, name: string][];
  related?: string[];
  mos?: MosFacts;
  need?: string[];
  train?: string[];
  /** Background on the unit or role, in short paragraphs. */
  about?: string[];
}
export type JobSource = 'army-10c' | 'army-3' | 'dafecd' | 'dafocd' | 'navmc' | 'earlier';

const JOBS = { army, 'marine-corps': marines, navy, 'air-force': airForce, 'space-force': spaceForce, 'coast-guard': coastGuard } as Record<Branch, Job[]>;
const DETAILS: Record<Branch, Record<string, JobDetail>> = { army: armyDetails, 'marine-corps': marineDetails, navy: navyDetails, 'air-force': airForceDetails, 'space-force': spaceForceDetails, 'coast-guard': coastGuardDetails };

/** Link and label for each current manual. 'earlier' has none: the page says so. */
export const JOB_SOURCES: Record<Exclude<JobSource, 'earlier'>, Source> = {
  'army-10c': { label: 'DA Pam 611-21, Chapter 10C, Enlisted MOS Specifications', url: 'https://api.army.mil/e2/c/downloads/2025/12/04/20612de5/chapter-10c-enlisted-mos-specifications.pdf' },
  'army-3': { label: 'DA Pam 611-21, Chapter 3, Officer Branches and Functional Areas', url: 'https://api.army.mil/e2/c/downloads/2025/12/04/e1190672/chapter-3-officer-branches-and-fas.pdf' },
  navmc: { label: 'NAVMC 1200.1M, Military Occupational Specialties Manual (FY2027)', url: 'https://www.marines.mil/Portals/1/Publications/NAVMC%201200.1M%20(SECURED).pdf' },
  dafecd: { label: 'Air Force Enlisted Classification Directory, October 31, 2025', url: 'https://tmd.texas.gov/Data/Sites/1/media/tmd-jobs/ang-dsg-vacancy/fy26/quarter-1/5763-dafecd--31-october-25-v2.5-final.pdf' },
  dafocd: { label: 'Air Force Officer Classification Directory, April 30, 2025', url: 'https://tmd.texas.gov/Data/Sites/1/media/tmd-jobs/ang-dsg-vacancy/fy25/quarter-3/air-force-officer-classification-directory-afocd-30-april-2025.pdf' },
};

const own = <T>(o: Record<string, T>, k: string): T | null => (Object.hasOwn(o, k) ? o[k] : null);
const slugify = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const keyOf = (j: Job) => `${j.category}|${j.code}`;
const id = (j: Job) => `${j.branch}|${keyOf(j)}`;

export const jobDetail = (j: Job): JobDetail | null => (j.code ? own(DETAILS[j.branch], keyOf(j)) : null);
export const jobExtra = (j: Job): JobMore => (j.code ? own(jobMore, id(j)) ?? {} : {});
/** The Army's own one-sentence summary, quoted on the page only when we have no write-up. */
export const armyQuote = (j: Job) => (j.branch === 'army' && j.code ? own(armyJobSummaries, keyOf(j)) : null);

/**
 * A job listed under several categories with the same code and title (Marine jobs open to
 * officers and warrant officers) gets one page, so two pages never say the same thing.
 */
const order = { enlisted: 0, officer: 1, warrant: 2 } as const;
const pages = new Map<string, { job: Job; slug: string; categories: Job['category'][] }>();
const groups = new Map<string, Job[]>();
for (const j of Object.values(JOBS).flat()) if (j.code) {
  const k = `${j.branch}|${j.code}|${j.title}`;
  groups.set(k, [...(groups.get(k) ?? []), j]);
}
const taken = new Set<string>();
for (const same of groups.values()) {
  const sorted = [...same].sort((a, b) => order[a.category] - order[b.category]);
  const main = sorted.find((j) => jobDetail(j)) ?? sorted.find((j) => armyQuote(j));
  if (!main) continue;
  let slug = slugify(`${main.code} ${main.title}`).slice(0, 70).replace(/-$/, '');
  if (taken.has(`${main.branch}/${slug}`)) slug = `${slug}-${main.category}`;
  taken.add(`${main.branch}/${slug}`);
  const page = { job: main, slug, categories: sorted.map((j) => j.category) };
  for (const j of same) pages.set(id(j), page);
}

export const jobPage = (j: Job) => (j.code ? pages.get(id(j)) ?? null : null);
export const jobHref = (j: Job) => { const p = jobPage(j); return p ? `/reference/jobs/${j.branch}/${p.slug}/` : null; };
/** One entry per page. */
export const jobPages = [...new Set(pages.values())];
export const branchJobs = (b: Branch) => JOBS[b];

/** "OccFld 03 Infantry" and "Infantry (CMF 11)" both read "Infantry". */
export const fieldName = (f: string) => f.replace(/^OccFld \d+\s*/, '').replace(/\s*\((?:CMF|Branch|Branches|FA|AOC)\s[^)]*\)$/, '');

/** What this branch calls the code, e.g. MOS, AOC, rating, designator or AFSC. */
export function codeWord(j: Pick<Job, 'branch' | 'category'>): string {
  if (j.branch === 'army') return j.category === 'officer' ? 'AOC' : 'MOS';
  if (j.branch === 'marine-corps') return 'MOS';
  if (j.branch === 'air-force') return 'AFSC';
  if (j.branch === 'space-force') return 'SFSC';
  if (j.branch === 'navy') return j.category === 'enlisted' ? 'Rating' : 'Designator';
  return j.category === 'enlisted' ? 'Rating' : 'Specialty';
}
