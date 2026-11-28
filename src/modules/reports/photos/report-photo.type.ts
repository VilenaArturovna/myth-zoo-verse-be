export enum ReportPhotoType {
  start = 'start',
  finish = 'finish',
  screenshot = 'screenshot',
}
export const PHOTO_FIELDS = {
  [ReportPhotoType.start]: 'startPhotoKey',
  [ReportPhotoType.finish]: 'finishPhotoKey',
  [ReportPhotoType.screenshot]: 'sagaScreenshotKey',
} as const;
export function isReportPhotoKey(
  key: string,
  reportId: string,
  type: ReportPhotoType,
): boolean {
  if (typeof key !== 'string') return false;
  const prefix = `reports/${reportId}/${type}/`;
  return (
    key.startsWith(prefix) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/.test(
      key.slice(prefix.length),
    )
  );
}

export const THUMBNAIL_FIELDS = {
  [ReportPhotoType.start]: 'startThumbnailKey',
  [ReportPhotoType.finish]: 'finishThumbnailKey',
} as const;
export type PhotoKeyField =
  | (typeof PHOTO_FIELDS)[ReportPhotoType]
  | (typeof THUMBNAIL_FIELDS)[keyof typeof THUMBNAIL_FIELDS];
export const ALL_PHOTO_FIELDS: PhotoKeyField[] = [
  ...Object.values(PHOTO_FIELDS),
  ...Object.values(THUMBNAIL_FIELDS),
];
export function thumbnailKeyFor(original: string): string {
  return original.replace(/\.(jpg|png|webp)$/, '.thumb.webp');
}
export function isReportThumbnailKey(
  key: string,
  reportId: string,
  type: ReportPhotoType,
): boolean {
  return (
    type !== ReportPhotoType.screenshot &&
    typeof key === 'string' &&
    key.endsWith('.thumb.webp') &&
    isReportPhotoKey(key.replace(/\.thumb\.webp$/, '.webp'), reportId, type)
  );
}
export function isReportObjectKey(key: string, reportId: string): boolean {
  return Object.values(ReportPhotoType).some(
    (type) =>
      isReportPhotoKey(key, reportId, type) ||
      isReportThumbnailKey(key, reportId, type),
  );
}
