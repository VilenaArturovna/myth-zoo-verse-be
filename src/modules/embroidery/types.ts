export enum EmbroideryProjectStatus {
  planned = 'planned',
  inProgress = 'inProgress',
  paused = 'paused',
  abandoned = 'abandoned',
  completed = 'completed',
}
export enum EmbroideryTrackingMethod {
  stitches = 'stitches',
  percentage = 'percentage',
}
export enum EmbroideryVisibility {
  private = 'private',
  public = 'public',
}
export enum EmbroideryPatternType {
  electronic = 'electronic',
  paper = 'paper',
}
export enum EmbroideryPhotoType {
  manufacturer = 'manufacturer',
  personal = 'personal',
  process = 'process',
}
export enum EmbroideryComplaintStatus {
  pending = 'pending',
  resolved = 'resolved',
  dismissed = 'dismissed',
}
// PostgreSQL NUMERIC(9,4) is returned as a string; do not install a lossy numeric parser.
export type EmbroideryDecimal = string;
export type EmbroideryPhotoMimeType = 'image/jpeg' | 'image/png' | 'image/webp';
