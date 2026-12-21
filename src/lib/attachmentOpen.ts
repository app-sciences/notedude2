/**
 * Showing an attachment without a shareable link (#346). The bytes are read as the signed-in
 * user, so Storage rules are checked on every read, and shown from a `blob:` URL made in this
 * page. That URL means nothing outside this browser session, unlike a storage download URL,
 * which carries a token that anyone holding it can use and that never expires.
 *
 * A `blob:` URL carries the app's own origin, so a file that can run script (HTML, SVG, XML…)
 * must never be shown from one. Only the types below open in a tab; everything else is saved
 * under its name.
 */

const VIEWABLE =
  /^(image\/(png|jpe?g|gif|webp|avif|bmp)|(audio|video)\/[a-z0-9][a-z0-9.+-]*|application\/pdf)$/;

/** The normalised type when a browser shows it without running anything, else null. */
export function viewableType(contentType: string): string | null {
  const type = contentType.split(";")[0].trim().toLowerCase();
  return VIEWABLE.test(type) ? type : null;
}

/**
 * Shows `blob` in `tab`, a tab opened earlier inside the user's gesture (opening one after the
 * read would be blocked as a popup), or saves it when its type may not be shown. Returns the
 * object URL the tab now depends on, which the caller revokes once the tab may be dropped
 * (seeking in audio or video reads the URL again), or null when nothing was opened.
 */
export function showAttachment(blob: Blob, name: string, tab: Window | null): string | null {
  const type = viewableType(blob.type);
  if (!type) {
    tab?.close();
    saveAttachment(blob, name);
    return null;
  }
  // Re-typed to the checked type, so what the browser renders is exactly what was vetted.
  const url = URL.createObjectURL(blob.type === type ? blob : blob.slice(0, blob.size, type));
  if (tab) tab.location.href = url;
  else window.open(url, "_blank", "noopener");
  return url;
}

function saveAttachment(blob: Blob, name: string): void {
  // A generic download type, so a browser that ignores `download` still saves it, never shows it.
  const url = URL.createObjectURL(blob.slice(0, blob.size, "application/octet-stream"));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The download has its own copy once it starts; a minute is ample.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
