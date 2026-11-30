import { useId, useState } from 'react';

/**
 * Basic pay for one grade by years of service, plus any allowances the visitor types in.
 * Allowances are entered, not looked up: BAH depends on location and dependents.
 */
type Props = { grade: string; year: number; steps: { label: string; monthly: number }[] };

const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const amount = (s: string) => Math.min(99999, Number(s) || 0);
const clean = (s: string) => s.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 8);

export default function PayCalculator({ grade, year, steps }: Props) {
  const id = useId();
  const [step, setStep] = useState(0);
  const [bah, setBah] = useState('');
  const [bas, setBas] = useState('');
  const base = steps[step].monthly;
  const total = base + amount(bah) + amount(bas);
  const field = 'h-12 w-full rounded-xl border border-bone/15 bg-ink-3 px-3 text-[16px] tabular-nums text-bone focus:border-accent';
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <form className="grid content-start gap-5 rounded-2xl border border-bone/10 bg-ink-2 p-5 md:p-6" onSubmit={(e) => e.preventDefault()} aria-label={`${grade} pay calculator`}>
        <label className="grid gap-2" htmlFor={`${id}-years`}>
          <span className="text-sm font-medium text-bone-2">Years of service</span>
          <select id={`${id}-years`} name="years" value={step} onChange={(e) => setStep(Number(e.target.value))} className={field}>
            {steps.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}
          </select>
        </label>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="grid gap-2">
            <span className="text-sm font-medium text-bone-2">Monthly BAH (optional)</span>
            <input inputMode="decimal" name="bah" value={bah} onChange={(e) => setBah(clean(e.target.value))} placeholder="0" autoComplete="off" className={field} />
          </label>
          <label className="grid gap-2">
            <span className="text-sm font-medium text-bone-2">Monthly BAS (optional)</span>
            <input inputMode="decimal" name="bas" value={bas} onChange={(e) => setBas(clean(e.target.value))} placeholder="0" autoComplete="off" className={field} />
          </label>
        </div>
        <p className="text-[14px] leading-6 text-bone-3">Use the allowance amounts on your pay statement, or look up your official rates.</p>
      </form>
      <div className="rounded-2xl border border-bone/10 bg-ink-2 p-5 md:p-6" aria-live="polite">
        <p className="text-sm font-medium text-bone-2">Estimated monthly total</p>
        <p className="mt-2 text-[40px] font-bold leading-none tabular-nums [font-stretch:108%]">{usd(total)}</p>
        <dl className="mt-6 divide-y divide-bone/10 border-t border-bone/10 text-[15px] tabular-nums">
          <div className="flex justify-between gap-4 py-3"><dt className="text-bone-2">Basic pay</dt><dd>{usd(base)}</dd></div>
          <div className="flex justify-between gap-4 py-3"><dt className="text-bone-2">12 months at this rate</dt><dd>{usd(total * 12)}</dd></div>
          <div className="flex justify-between gap-4 py-3"><dt className="text-bone-2">Drill weekend (4 drills)</dt><dd>{usd(Math.round((base / 30) * 100) / 100 * 4)}</dd></div>
        </dl>
        <p className="mt-4 text-[13px] leading-5 text-bone-3">Unofficial {year} estimate before taxes. Drill pay is for the Guard and Reserve and does not include allowances.</p>
      </div>
    </div>
  );
}
