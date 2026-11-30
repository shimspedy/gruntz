import { useEffect, useMemo, useState } from 'react';

/**
 * Filters a long list already on the page (the dictionary, a branch's jobs). The full list
 * is plain HTML, so it can be read, linked to and indexed without JavaScript; this only
 * hides what does not match. Rows carry data-term and data-kind. Any element with
 * data-letter is a group, hidden when nothing inside it matches.
 */
type Props = { kinds: { id: string; name: string }[]; total: number; label: string; example: string; noun: string };

export default function ListFilter({ kinds, total, label, example, noun }: Props) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [shown, setShown] = useState(total);
  const q = useMemo(() => query.trim().toLowerCase(), [query]);

  useEffect(() => {
    let count = 0;
    document.querySelectorAll<HTMLElement>('[data-term]').forEach((el) => {
      const match = (kind === 'all' || el.dataset.kind === kind) && (!q || (el.dataset.term ?? '').includes(q));
      el.hidden = !match;
      if (match) count += 1;
    });
    document.querySelectorAll<HTMLElement>('[data-letter]').forEach((el) => { el.hidden = !el.querySelector('[data-term]:not([hidden])'); });
    setShown(count);
  }, [q, kind]);

  return (
    <div className="rounded-2xl border border-bone/10 bg-ink-2 p-5 md:p-6">
      <label className="grid gap-2">
        <span className="text-sm font-medium text-bone-2">{label}</span>
        <input type="search" name="term" value={query} onChange={(e) => setQuery(e.target.value.slice(0, 60))} placeholder={example} autoComplete="off" spellCheck={false}
          className="h-12 w-full rounded-xl border border-bone/15 bg-ink-3 px-4 text-[17px] text-bone focus:border-accent" />
      </label>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Show">
        {[{ id: 'all', name: 'All' }, ...(kinds.length > 1 ? kinds : [])].map((k) => (
          <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}
            className={`min-h-10 rounded-full border px-4 text-[14px] transition-colors duration-150 ${kind === k.id ? 'border-bone bg-bone text-ink' : 'border-bone/15 text-bone-2 hover:border-bone/40 hover:text-bone'}`}>
            {k.name}
          </button>
        ))}
      </div>
      <p className="mt-4 text-[14px] text-bone-3 tabular-nums" aria-live="polite">{shown ? `${shown} of ${total} ${noun}` : `No ${noun} match. Try a shorter word or choose All.`}</p>
    </div>
  );
}
