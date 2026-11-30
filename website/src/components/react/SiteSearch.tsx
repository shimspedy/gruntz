import { useMemo, useRef, useState } from 'react';
import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { indexRows, search, type Indexed } from '../../data/tools/search';

export interface SiteSearchProps {
  labels: { label: string; placeholder: string; tryOne: string; loading: string; failed: string; none: string; one: string; many: string; more: string };
  examples: string[];
}

const LIMIT = 8;

/**
 * Homepage search over every page. cmdk handles the arrow keys and Enter. The ranking is our
 * own (data/tools/search.ts), so an exact code like 0311 always comes first. The index is one
 * static file on this site, loaded on first use. Results are real links, so opening one in a
 * new tab works.
 */
export default function SiteSearch({ labels, examples }: SiteSearchProps) {
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<Indexed[] | null>(null);
  const [failed, setFailed] = useState(false);
  const loading = useRef(false);
  const clicked = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  async function load() {
    if (entries || loading.current) return;
    loading.current = true;
    setFailed(false);
    try {
      const res = await fetch('/search-index.json');
      if (!res.ok) throw new Error(String(res.status));
      const rows = indexRows(await res.json());
      if (!rows.length) throw new Error('empty index');
      setEntries(rows);
    } catch {
      setFailed(true);
    } finally {
      loading.current = false;
    }
  }

  function change(value: string) {
    setQuery(value.slice(0, 60));
    void load();
  }

  const open = query.trim().length > 0;
  const results = useMemo(() => (entries ? search(entries, query) : []), [entries, query]);
  const shown = results.slice(0, LIMIT);
  const status = !open ? ''
    : failed ? labels.failed
    : !entries ? labels.loading
    : !results.length ? labels.none
    : results.length === 1 ? labels.one
    : (results.length > LIMIT ? labels.more : labels.many).replace('{shown}', String(shown.length)).replace('{n}', results.length.toLocaleString('en-US'));

  return (
    <Command shouldFilter={false} loop label={labels.label} onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } }}>
      <label className="block">
      <span className="mb-2 block text-[15px] font-semibold text-bone">{labels.label}</span>
      <span className="flex items-center gap-3 rounded-2xl border border-bone/25 bg-ink px-4 transition-colors duration-150 ease-out focus-within:border-accent-text focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-text md:px-5">
        <Search aria-hidden="true" strokeWidth={1.5} className="size-5 shrink-0 text-bone-3" />
        <Command.Input
          ref={input} value={query} onValueChange={change} onFocus={load} name="q" inputMode="search" enterKeyHint="go"
          autoCapitalize="none" placeholder={labels.placeholder}
          className="h-14 min-w-0 flex-1 bg-transparent text-[17px] text-bone outline-none placeholder:text-bone-3 md:h-16 md:text-[19px]"
        />
      </span>
      </label>

      {open ? null : (
        <div className="mt-3 flex flex-wrap items-center gap-x-1 text-[15px] text-bone-2">
          <span className="mr-1">{labels.tryOne}</span>
          {examples.map((x) => (
            <button key={x} type="button" onClick={() => { change(x); input.current?.focus(); }}
              className="min-h-11 rounded-full px-3 font-semibold text-accent-text transition-colors duration-150 ease-out hover:text-bone">
              {x}
            </button>
          ))}
        </div>
      )}

      <p className={open ? 'mt-4 text-[15px] text-bone-2 tabular-nums' : 'sr-only'} role="status">{status}</p>

      <Command.List label={labels.label} className={shown.length ? 'mt-3' : ''}>
        {shown.map(([title, kind, href]) => (
          <Command.Item
            key={`${href}|${title}|${kind}`} value={`${href}|${title}|${kind}`} asChild
            // cmdk calls this for clicks too. The link handles its own clicks, so only Enter lands here.
            onSelect={() => { if (clicked.current) clicked.current = false; else window.location.assign(href); }}
          >
            <a href={href} hrefLang="en" lang="en" tabIndex={-1} onClick={() => { clicked.current = true; }}
              className="grid min-h-12 gap-x-6 rounded-xl px-4 py-2.5 data-[selected=true]:bg-ink-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline">
              <span className="text-[17px] font-semibold leading-snug text-bone [overflow-wrap:anywhere]">{title}</span>
              <span className="text-[14px] text-bone-3">{kind}</span>
            </a>
          </Command.Item>
        ))}
      </Command.List>
    </Command>
  );
}
