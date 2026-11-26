// On Android there is no store listing yet, so every App Store link opens the waitlist
// dialog (src/components/AndroidWaitlist.astro) instead. Entries go to Netlify Forms.
// Bundled rather than inline: the Content-Security-Policy allows scripts from this origin only.

const isAndroid = /android/i.test(navigator.userAgent);
const dialog = document.getElementById('android-waitlist') as HTMLDialogElement | null;

if (isAndroid && dialog && typeof dialog.showModal === 'function') {
  const es = document.documentElement.lang === 'es';
  const label = es ? 'Lista de espera Android' : 'Join the Android waitlist';
  const isStoreLink = (a: Element | null): a is HTMLAnchorElement =>
    !!a && a instanceof HTMLAnchorElement && a.href.startsWith('https://apps.apple.com/');

  // Relabel the text buttons, hide the App Store badges and the iPhone-only notes.
  document.querySelectorAll('a[href^="https://apps.apple.com/"]').forEach((a) => {
    if (a.querySelector('img')) (a as HTMLElement).hidden = true;
    else if (a.hasAttribute('data-cta')) a.textContent = label;
  });
  document.querySelectorAll<HTMLElement>('[data-ios-only]').forEach((el) => (el.hidden = true));

  const form = dialog.querySelector('form')!;
  const status = dialog.querySelector<HTMLElement>('[data-waitlist-status]')!;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  // Delegated, so links rendered later by the React islands (the phone menu) are covered too.
  document.addEventListener('click', (event) => {
    const link = (event.target as Element | null)?.closest?.('a');
    if (!isStoreLink(link)) return;
    event.preventDefault();
    (form.elements.namedItem('page') as HTMLInputElement).value = location.pathname;
    (form.elements.namedItem('placement') as HTMLInputElement).value = link.dataset.cta ?? 'link';
    status.textContent = '';
    dialog.showModal();
  });

  dialog.querySelector('[data-waitlist-close]')?.addEventListener('click', () => dialog.close());
  // A tap on the backdrop lands on the dialog element itself.
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    submit.disabled = true;
    try {
      const body = new URLSearchParams();
      new FormData(form).forEach((value, key) => body.append(key, String(value)));
      const res = await fetch('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      if (!res.ok) throw new Error(String(res.status));
      status.textContent = dialog.dataset.done ?? '';
      form.reset();
      window.setTimeout(() => dialog.close(), 2400);
    } catch {
      status.textContent = dialog.dataset.fail ?? '';
    } finally {
      submit.disabled = false;
    }
  });
}
