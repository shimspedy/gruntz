// Android waitlist dialog (src/components/AndroidWaitlist.astro). Entries go to Netlify Forms.
// - Any [data-android-waitlist] button opens it, on every device.
// - On Android there is no store listing yet, so App Store links that stand alone (header,
//   homepage, footer) open it too. Links inside a [data-store-pair] sit next to their own
//   Android button and are left as they are.
// Bundled rather than inline: the Content-Security-Policy allows scripts from this origin only.

const dialog = document.getElementById('android-waitlist') as HTMLDialogElement | null;

if (dialog && typeof dialog.showModal === 'function') {
  const isAndroid = /android/i.test(navigator.userAgent);
  const es = document.documentElement.lang === 'es';
  const label = es ? 'Lista de espera Android' : 'Join the Android waitlist';
  const isLoneStoreLink = (a: Element | null): a is HTMLAnchorElement =>
    !!a && a instanceof HTMLAnchorElement && a.href.startsWith('https://apps.apple.com/') && !a.closest('[data-store-pair]');

  if (isAndroid) {
    document.querySelectorAll('a[href^="https://apps.apple.com/"]').forEach((a) => {
      if (!isLoneStoreLink(a)) return;
      if (a.querySelector('img')) (a as HTMLElement).hidden = true;
      else if (a.hasAttribute('data-cta')) a.textContent = label;
    });
  }

  const form = dialog.querySelector('form')!;
  const status = dialog.querySelector<HTMLElement>('[data-waitlist-status]')!;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  const open = (placement: string) => {
    (form.elements.namedItem('page') as HTMLInputElement).value = location.pathname;
    (form.elements.namedItem('placement') as HTMLInputElement).value = placement;
    status.textContent = '';
    dialog.showModal();
  };

  // Delegated, so links rendered later by the React islands (the phone menu) are covered too.
  document.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    const button = target?.closest?.<HTMLElement>('[data-android-waitlist]');
    if (button) {
      event.preventDefault();
      open(button.dataset.androidWaitlist || 'button');
      return;
    }
    const link = target?.closest?.('a') ?? null;
    if (isAndroid && isLoneStoreLink(link)) {
      event.preventDefault();
      open(link.dataset.cta ?? 'link');
    }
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
