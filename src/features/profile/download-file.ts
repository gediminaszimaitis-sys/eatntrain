/** Hands a text to the browser as a file download (web only). Returns false when the browser cannot do it. Nothing is uploaded. */
export function downloadTextFile(name: string, text: string, mime = 'application/json'): boolean {
  try {
    if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') return false;
    const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000); // after the browser has taken the file
    return true;
  } catch {
    return false;
  }
}
