// Bellekteki Blob'u dosya olarak indirir (geçici nesne adresi kısa sürede bırakılır). İçerik günlüğe ya da depoya yazılmaz.
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
