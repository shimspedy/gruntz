/** Ranking for the homepage search. Kept apart from the component so it can be tested. */
export type SearchRow = [title: string, kind: string, href: string, extra?: string];

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** "E5", "e 5" and "E-5" are the same pay grade, and so on for warrant officers and officers. */
const grades = (s: string) => s.replace(/\b([ewo]) (\d{1,2})\b/g, '$1$2');
const key = (s: string) => grades(norm(s));
/** Words people type for a branch, and the words our pages use. */
const ALIASES = new Map([['usmc', 'marine corps'], ['marines', 'marine'], ['usaf', 'air force'], ['ussf', 'space force'], ['uscg', 'coast guard'], ['usn', 'navy']]);

export interface Indexed { row: SearchRow; title: string; all: string }

/** Only addresses on this site, and only rows in the expected shape. */
export function indexRows(data: unknown): Indexed[] {
  if (!Array.isArray(data)) return [];
  return data
    .filter((r): r is SearchRow => Array.isArray(r) && r.slice(0, 3).every((v) => typeof v === 'string') && /^\/(?![/\\])/.test(r[2]))
    .map((row) => ({ row, title: key(row[0]), all: ` ${key(`${row[0]} ${row[1]} ${row[3] ?? ''}`)}` }));
}

/**
 * Every word must start a word in the entry. Best matches first; ties keep the index order.
 * Dictionary entries come after pages whose title matches, so "PFT" leads with a calculator.
 */
export function search(entries: Indexed[], query: string): SearchRow[] {
  const q = key(query).split(' ').map((w) => ALIASES.get(w) ?? w).join(' ');
  if (!q) return [];
  const words = q.split(' ');
  const scored: { row: SearchRow; score: number; i: number }[] = [];
  entries.forEach((e, i) => {
    if (!words.every((w) => e.all.includes(` ${w}`))) return;
    const score = e.title === q ? 4 : e.title.startsWith(`${q} `) ? 3 : e.title.startsWith(q) ? 2 : words.every((w) => ` ${e.title}`.includes(` ${w}`)) ? 1 : 0;
    scored.push({ row: e.row, score: e.row[1] === 'Dictionary' ? Math.min(score, 0.5) : score, i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((s) => s.row);
}
