const UUID =
  '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
export function isEmbroideryPhotoKey(key: string, projectId: string): boolean {
  // Scope is checked before deletion/signing: journal corruption cannot delete other modules' files.
  const prefix = `embroidery/projects/${projectId}/`;
  return (
    typeof key === 'string' &&
    key.startsWith(prefix) &&
    new RegExp(`^${UUID}(?:\\.thumb)?\\.webp$`).test(key.slice(prefix.length))
  );
}
export const photoKeys = (projectId: string, photoId: string) => ({
  imageKey: `embroidery/projects/${projectId}/${photoId}.webp`,
  thumbnailKey: `embroidery/projects/${projectId}/${photoId}.thumb.webp`,
});
