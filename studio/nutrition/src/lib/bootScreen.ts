// The nutrition library can take several seconds to open on first use.
export const BOOT_BUILT_MS = 0
export const BOOT_WAVE_DELAY_MS = 0
export const BOOT_WAVE_MS = 1
export const BOOT_MARKUP = '<div id="boot"><img src="/gruntz-nutrition.png" alt="Gruntz" width="56" height="56"/><strong>Nutrition</strong><p id="boot-text" role="status"></p></div>'
export const BOOT_CSS = '#boot{position:fixed;inset:0;z-index:2147483000;display:grid;align-content:center;justify-items:center;gap:12px;background:var(--bg);color:var(--label);font:600 20px system-ui;transition:opacity .2s}#boot img{border-radius:12px}#boot.out{opacity:0;pointer-events:none}#boot-text{margin:0;min-height:1.4em;font:400 14px system-ui;color:var(--label-2)}'
