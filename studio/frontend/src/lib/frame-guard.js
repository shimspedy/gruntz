// The training shell must never boot inside its own Nutrition frame. Native plugins exist only in
// the main frame, so a shell started there shows its sign-in with "plugin is not implemented".
// Any link that escapes the Nutrition app's base path lands here: send the frame back to Nutrition.
let nested = false
try { nested = window.top !== window && window.parent.location.origin === window.location.origin } catch { nested = false }
if (nested) {
  window.location.replace('/nutrition-app/index.html')
  // Stop the rest of the module graph from rendering a second app in the frame.
  throw new Error('Gruntz shell opened inside the Nutrition frame; returning to Nutrition.')
}
