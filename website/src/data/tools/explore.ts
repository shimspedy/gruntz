import type { Lang } from '../../i18n/content';
import { guides, testGuides, trainingGuides, guidePath } from '../guides';
import { branchShort, catalog, jobWord, livePaths } from './catalog';
import { branchJobs, codeWord, jobHref, jobPages } from './job-pages';
import { payHref, rankHref } from './pay-helpers';
import { devices } from './reference/devices';
import { terms, termId } from './reference/dictionary';
import { medals, MEDAL_CLASSES } from './reference/medals';
import { ranks } from './reference/ranks';
import type { SearchRow } from './search';
import { BRANCHES, type Branch } from './types';

/**
 * The homepage directory and its search index. Everything comes from the data behind the
 * pages, so a new page shows up on its own and nothing links to a page that does not exist.
 *
 * Uses catalog.ts, so Astro/Vite only.
 */
export interface Topic { name: string; blurb: string; href: string; count?: number }

export function topics(lang: Lang): Topic[] {
  const es = lang === 'es';
  const item = (en: Omit<Topic, 'href' | 'count'>, esText: Omit<Topic, 'href' | 'count'>, href: string, count?: number): Topic => ({ ...(es ? esText : en), href, count });
  const calculators = catalog().filter((i) => i.href.startsWith('/tools/')).length;
  return [
    item({ name: 'Calculators', blurb: 'Fitness test scores, body composition and promotion' }, { name: 'Calculadoras', blurb: 'Pruebas físicas, composición corporal y ascensos' }, '/tools/', calculators),
    item({ name: 'Fitness test guides', blurb: 'Events, scoring and how to train' }, { name: 'Guías de pruebas físicas', blurb: 'Eventos, puntuación y cómo entrenar' }, '/fitness-tests/', testGuides.length),
    item({ name: 'Training guides', blurb: 'Running, rucking, pull-ups, planks and boot camp' }, { name: 'Guías de entrenamiento', blurb: 'Carrera, marcha con carga, dominadas, plancha y más' }, '/training/', trainingGuides.length),
    item({ name: 'Military jobs', blurb: 'What each MOS, AFSC and rating does' }, { name: 'Trabajos militares', blurb: 'Qué hace cada MOS, AFSC y especialidad' }, '/reference/jobs/', jobPages.length),
    item({ name: 'Ranks', blurb: 'Insignia, pay grades and order' }, { name: 'Rangos', blurb: 'Insignias, grados de pago y orden' }, '/reference/ranks/', ranks.length),
    item({ name: 'Military pay', blurb: 'Monthly basic pay by rank and years of service' }, { name: 'Salario militar', blurb: 'Salario base mensual por rango y años de servicio' }, '/reference/military-pay-chart/'),
    item({ name: 'Medals', blurb: 'What each one is for and who can earn it' }, { name: 'Medallas', blurb: 'Para qué es cada una y quién puede recibirla' }, '/reference/medals/', medals.length),
    item({ name: 'Ribbons', blurb: 'Branch lists and rack builders' }, { name: 'Cintas', blurb: 'Listas por rama y creadores de pasadores' }, '/reference/awards/'),
    item({ name: 'Ribbon devices', blurb: 'Oak leaf clusters, stars and the “V”' }, { name: 'Dispositivos de cintas', blurb: 'Hojas de roble, estrellas y la “V”' }, '/reference/medals/devices/', devices.length),
    item({ name: 'Military dictionary', blurb: 'Acronyms, slang and radio phrases' }, { name: 'Diccionario militar', blurb: 'Siglas, jerga y frases de radio' }, '/reference/military-dictionary/', terms.length),
    item({ name: 'Military bases', blurb: 'Major bases for each branch' }, { name: 'Bases militares', blurb: 'Las bases principales de cada rama' }, '/reference/military-bases/'),
    item({ name: 'Branch history', blurb: 'Founding dates, leaders and equipment' }, { name: 'Historia de cada rama', blurb: 'Fundación, líderes y equipo' }, '/heritage/'),
    item({ name: 'Phonetic alphabet', blurb: 'Alpha to Zulu, numbers and radio words' }, { name: 'Alfabeto fonético', blurb: 'De Alpha a Zulu, números y palabras de radio' }, '/reference/phonetic-alphabet/'),
    item({ name: 'Rank to GS grade', blurb: 'Military grades next to civilian GS grades' }, { name: 'Rango y grado GS', blurb: 'Grados militares junto a los grados civiles GS' }, '/reference/military-rank-to-gs/'),
  ];
}

const testBranch = (b: Branch) => testGuides.filter((g) => g.branch === BRANCHES.find((x) => x.id === b)!.name);

/** A branch's pages that catalog() does not list. /tools/<branch>/ shows both, so nothing is missing there. */
export function branchExtras(id: Branch): { name: string; href: string; blurb: string }[] {
  const live = livePaths();
  const short = branchShort(id);
  return [
    ...testBranch(id).map((g) => ({ name: `${g.name} guide`, href: guidePath(g), blurb: g.summary })),
    { name: `${short} ranks`, href: `/reference/ranks/${id}/`, blurb: 'Titles, insignia and pay grades.' },
    { name: `${short} pay`, href: `/reference/military-pay-chart/${id}/`, blurb: 'Monthly basic pay by rank.' },
    { name: `${short} medals`, href: `/reference/medals/branch/${id}/`, blurb: 'What each medal is for.' },
    { name: `${short} bases`, href: `/reference/military-bases/${id}/`, blurb: 'Major bases.' },
  ].filter((l) => l.href.startsWith('/fitness-tests/') || live.has(l.href));
}

/** [title, what it is, address, extra words to match]. Kept short: the browser downloads all of it. */
export function searchRows(): SearchRow[] {
  const live = livePaths();
  const rows: SearchRow[] = [];
  const add = (title: string, kind: string, href: string | null, extra = '') => {
    if (href) rows.push(extra ? [title, kind, href, extra.toLowerCase()] : [title, kind, href]);
  };
  for (const t of topics('en')) add(t.name, 'All branches', t.href, t.blurb);
  const topicHrefs = new Set(rows.map((r) => r[2]));
  for (const i of catalog()) if (!topicHrefs.has(i.href)) add(i.name, i.group, i.href, i.group === 'Body composition' ? `${i.blurb} body fat calculator height weight tape` : i.blurb);
  for (const g of guides) add(g.name, g.kind === 'test' ? 'Fitness test guide' : 'Training guide', guidePath(g), g.summary);
  add('Military reference', 'All branches', '/reference/', 'jobs ranks pay medals');
  add('Military rank lists', 'All branches', '/reference/rank-lists/', 'enlisted warrant officer');
  add('Medals by branch', 'All branches', '/reference/medals/branch/', 'compare');
  add('Medals by type', 'All branches', '/reference/medals/class/', 'decoration campaign service');
  add('Help and support', 'Gruntz app', '/support/', 'contact email subscription faq');
  for (const b of BRANCHES) {
    const branchPages: [string, string][] = [
      [`${b.short} tools`, `/tools/${b.id}/`],
      [`${b.short} ranks`, `/reference/ranks/${b.id}/`],
      [`${b.short} enlisted ranks`, `/reference/rank-lists/${b.id}-enlisted-ranks/`],
      [`${b.short} warrant officer ranks`, `/reference/rank-lists/${b.id}-warrant-officer-ranks/`],
      [`${b.short} officer ranks`, `/reference/rank-lists/${b.id}-officer-ranks/`],
      [`${b.short} pay chart`, `/reference/military-pay-chart/${b.id}/`],
      [`${b.short} medals`, `/reference/medals/branch/${b.id}/`],
      [`${b.short} bases`, `/reference/military-bases/${b.id}/`],
    ];
    for (const [name, href] of branchPages) if (live.has(href)) add(name, 'Branch page', href);
  }
  // A few special posts have no page of their own, so they would all lead to the branch list.
  for (const r of ranks) {
    const href = rankHref(r);
    if (href === `/reference/ranks/${r.branch}/`) continue;
    add(`${r.title} (${r.abbr})`, `${branchShort(r.branch)} rank, ${r.grade}`, href);
    add(`${r.title} pay`, `${branchShort(r.branch)} pay, ${r.grade}`, payHref(r), r.abbr);
  }
  for (const m of medals) add(m.name, 'Medal', `/reference/medals/${m.slug}/`);
  for (const c of MEDAL_CLASSES) add(c.plural, 'Medals by type', `/reference/medals/class/${c.id}/`);
  for (const d of devices) add(d.name, 'Ribbon device', `/reference/medals/devices/${d.slug}/`);
  for (const { job } of jobPages) add(`${job.code} ${job.title}`, `${branchShort(job.branch)} ${codeWord(job)}`, jobHref(job));
  for (const t of terms) add(t.term, 'Dictionary', `/reference/military-dictionary/#${termId(t)}`, t.full ?? '');
  // Jobs with no page of their own still lead somewhere: their branch's list.
  const listed = new Set(jobPages.map(({ job }) => `${job.branch}|${job.code}`));
  for (const b of BRANCHES) for (const j of branchJobs(b.id)) {
    const key = `${b.id}|${j.code}`;
    if (!j.code || listed.has(key) || jobHref(j)) continue;
    listed.add(key);
    add(`${j.code} ${j.title}`, `${b.short} ${codeWord(j)}, in the job list`, `/reference/jobs/${b.id}/`);
  }
  return rows;
}
