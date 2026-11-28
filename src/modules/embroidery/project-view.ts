import { OWNER_FIELDS, PUBLIC_FIELDS } from './project-fields';
import { completionValue } from './project-rules';
import { EmbroideryProjectStatus } from './types';

// Separate public projection: adding a column to the ORM never publishes it automatically.
export class PublicEmbroideryProjectDto {
  id: string;
  title: string;
  trackingMode: string;
  completedAt: string | null;
  designer: { id: string; name: string } | null;
  author: { id: string; username: string; firstName: string };
  cover: Record<string, unknown> | null;
  progressPercentage: 100 | null;
  constructor(row: Record<string, any>) {
    for (const key of PUBLIC_FIELDS)
      if (row[key] !== undefined) this[key] = row[key];
    this.trackingMode = row.trackingMethod;
    this.completedAt = completionValue(row);
    this.designer = row.designerId
      ? { id: row.designerId, name: row.designerName }
      : null;
    this.author = {
      id: row.authorId,
      username: row.authorUsername,
      firstName: row.authorFirstName,
    };
    this.cover = row.coverId
      ? {
          id: row.coverId,
          type: row.coverType,
          width: row.coverWidth,
          height: row.coverHeight,
          mimeType: row.coverMimeType,
          uploadedAt: row.coverUploadedAt,
        }
      : null;
    // A terminal status is a display rule, not a fabricated diary entry or progress calculation.
    this.progressPercentage =
      row.status === EmbroideryProjectStatus.completed ? 100 : null;
  }
}
export class OwnEmbroideryProjectDto extends PublicEmbroideryProjectDto {
  constructor(row: Record<string, any>) {
    super(row);
    for (const key of OWNER_FIELDS)
      if (row[key] !== undefined) this[key] = row[key];
    this.completedAt = completionValue(row);
    if (this.cover)
      Object.assign(this.cover, {
        imageKey: row.coverImageKey,
        thumbnailKey: row.coverThumbnailKey,
      });
  }
}
