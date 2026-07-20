// Opens the file in a new browser tab — the browser displays PDFs, images,
// and text natively; everything else triggers a download automatically.
export async function openFileUrl(url: string, _name: string): Promise<string | null> {
  window.open(url, '_blank', 'noopener,noreferrer');
  return null;
}

// Fetches the file and triggers a browser download via a temporary anchor.
export async function shareFileUrl(url: string, name: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Server returned ${res.status}`);
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = name;
  a.click();
  URL.revokeObjectURL(objectUrl);
}
