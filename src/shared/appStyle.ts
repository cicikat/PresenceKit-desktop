// Tauri adds a per-document style nonce in release. Keep the same permission
// for the app's own animations and selected local theme, layout and design CSS.
// Never use this for documents, file previews, messages or script elements.
export function appStyle(): HTMLStyleElement {
  const style = document.createElement('style');
  const nonce = document.getElementById('presence-bootstrap')?.nonce;
  if (nonce) style.nonce = nonce;
  return style;
}
