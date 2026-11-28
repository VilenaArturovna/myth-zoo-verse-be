import { ApiProperty } from '@nestjs/swagger';
import type { EmbroideryProgressCalculator } from './analytics/progress.calculator';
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
  }
}

// This projection is used exclusively by GET /projects/my, never by the catalogue.
export class OwnEmbroideryProjectListItemDto extends OwnEmbroideryProjectDto {
  @ApiProperty({ type: Number, nullable: true, minimum: 0, maximum: 100 })
  progressPercent: number | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Exact integer as a string, including values above JS safe integer precision',
  })
  completedNormalizedStitches: string | null;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  lastEntryDate: string | null;
  @ApiProperty({ type: String, format: 'uri', nullable: true })
  coverThumbnailUrl: string | null;
  constructor(
    row: Record<string, any>,
    progress: ReturnType<EmbroideryProgressCalculator['progress']>,
    lastEntryDate: string | null,
    coverThumbnailUrl: string | null,
  ) {
    super(row);
    // Only the bounded display percentage is converted to Number; integer volumes stay exact.
    this.progressPercent =
      progress.percentage === null ? null : Number(progress.percentage);
    this.completedNormalizedStitches = progress.normalizedCompleted;
    this.lastEntryDate = lastEntryDate;
    this.coverThumbnailUrl = coverThumbnailUrl;
  }
}
