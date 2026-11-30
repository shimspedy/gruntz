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
    item({ name: 'Ribbon devices', blurb: 'Oak leaf clusters, stars and the “V”' }, { name: 'Dispositivos de cintas', blurb: 'Hojas de roble, estrellas y la “V”' }, '/reference/medals/devices/', devices.length),
    item({ name: 'Military dictionary', blurb: 'Acronyms, slang and radio phrases' }, { name: 'Diccionario militar', blurb: 'Siglas, jerga y frases de radio' }, '/reference/military-dictionary/', terms.length),
    item({ name: 'Military bases', blurb: 'Major bases for each branch' }, { name: 'Bases militares', blurb: 'Las bases principales de cada rama' }, '/reference/military-bases/'),
    item({ name: 'Phonetic alphabet', blurb: 'Alpha to Zulu, numbers and radio words' }, { name: 'Alfabeto fonético', blurb: 'De Alpha a Zulu, números y palabras de radio' }, '/reference/phonetic-alphabet/'),
    item({ name: 'Rank to GS grade', blurb: 'Military grades next to civilian GS grades' }, { name: 'Rango y grado GS', blurb: 'Grados militares junto a los grados civiles GS' }, '/reference/military-rank-to-gs/'),
  ];
}

const testBranch = (b: Branch) => testGuides.filter((g) => g.branch === BRANCHES.find((x) => x.id === b)!.name);

/** Each branch's own pages. Link names drop the branch, since it is the heading above them. */
export function branchLinks(lang: Lang): { id: Branch; name: string; href: string; links: { name: string; href: string }[] }[] {
  const es = lang === 'es';
  const live = livePaths();
  const items = catalog();
  return BRANCHES.map((b) => {
    const short = branchShort(b.id);
    const trim = (name: string) => {
      const rest = name.startsWith(`${short} `) ? name.slice(short.length + 1) : name;
      return rest.charAt(0).toUpperCase() + rest.slice(1);
    };
    const own = items.filter((i) => i.branch === b.id);
    const links = [
      ...own.filter((i) => i.group === 'Fitness tests').map((i) => ({ name: trim(i.name), href: i.href })),
      ...testBranch(b.id).map((g) => ({ name: `${trim(g.name)} ${es ? '(guía)' : 'guide'}`, href: guidePath(g) })),
      ...own.filter((i) => i.group === 'Body composition').map((i) => ({ name: es ? 'Composición corporal' : 'Body composition', href: i.href })),
      ...own.filter((i) => i.group === 'Career and promotion' && i.href.startsWith('/tools/')).map((i) => ({ name: trim(i.name), href: i.href })),
      { name: es ? `Trabajos (${jobWord[b.id].short})` : trim(jobWord[b.id].plural), href: `/reference/jobs/${b.id}/` },
      { name: es ? 'Rangos' : 'Ranks', href: `/reference/ranks/${b.id}/` },
      { name: es ? 'Salario' : 'Pay', href: `/reference/military-pay-chart/${b.id}/` },
      { name: es ? 'Medallas' : 'Medals', href: `/reference/medals/branch/${b.id}/` },
      ...own.filter((i) => i.group === 'Reference').map((i) => ({ name: es ? 'Cintas' : trim(i.name), href: i.href })),
      { name: es ? 'Bases' : 'Bases', href: `/reference/military-bases/${b.id}/` },
      ...own.filter((i) => i.group === 'Heritage').map((i) => ({ name: es ? 'Historia' : 'History', href: i.href })),
    ].filter((l) => l.href.startsWith('/fitness-tests/') || live.has(l.href));
    return { id: b.id, name: short, href: `/tools/${b.id}/`, links };
  });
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
