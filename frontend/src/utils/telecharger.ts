/** Fait télécharger un fichier au navigateur. */
export function telecharger(contenu: Blob, nomFichier: string): void {
  const url = URL.createObjectURL(contenu);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomFichier;
  document.body.append(a);
  a.click();
  a.remove();
  // Laisse le temps au navigateur de démarrer le téléchargement.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Horodatage pour un nom de fichier : `2025-01-01_14h00` (date ISO naïve ou maintenant). */
export function horodatage(iso?: string | null): string {
  const base = iso ?? new Date().toISOString();
  return base.slice(0, 16).replace('T', '_').replace(':', 'h');
}
