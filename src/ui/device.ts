/** Only iPhone and iPad have `standalone`. 'missing' means the game runs there in a browser tab, where its data is not safe. */
export function homeScreen(): 'on' | 'missing' | 'other' {
  const n = navigator as Navigator & { standalone?: boolean };
  if (n.standalone === undefined || n.maxTouchPoints < 2) return 'other';
  return n.standalone ? 'on' : 'missing';
}

/** The share sheet on phones and tablets, because a Home Screen app has no downloads list. A plain download everywhere else. */
export async function giveFile(name: string, text: string): Promise<void> {
  const file = new File([text], name, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const a = document.createElement('a'), url = URL.createObjectURL(file);
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
