import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { ReportGalleryRecord } from './report-gallery.read.dao';

export class ReportGalleryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  authorId?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 100000 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}
export interface GalleryPhotoUrls {
  start: string;
  finish: string;
  screenshot?: string;
  startThumbnail?: string;
  finishThumbnail?: string;
}
// Explicit public allowlist; never spread an ORM row or reuse an owner/reviewer DTO.
export class ReportGalleryItemDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ format: 'uuid' }) authorId: string;
  @ApiProperty({ nullable: true }) authorUsername: string | null;
  @ApiProperty({ nullable: true }) reviewerUsername: string | null;
  @ApiProperty({ nullable: true }) codeWord: string | null;
  @ApiPropertyOptional({ format: 'date-time' }) createdAt?: string;
  @ApiPropertyOptional({ format: 'date-time' }) updatedAt?: string;
  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  submittedAt?: string;
  @ApiPropertyOptional() startThumbnailUrl?: string;
  @ApiPropertyOptional() finishThumbnailUrl?: string;
  @ApiProperty({ format: 'date-time' }) approvedAt: string;
  @ApiProperty() crosses: number;
  @ApiProperty() halfCrosses: number;
  @ApiProperty() backstitch: number;
  @ApiProperty() petits: number;
  @ApiProperty() beads: number;
  @ApiProperty() stitchesNormalized: number;
  @ApiProperty() startPhotoUrl: string;
  @ApiProperty() finishPhotoUrl: string;
  @ApiPropertyOptional() sagaScreenshotUrl?: string;
  constructor(row: ReportGalleryRecord, urls: GalleryPhotoUrls) {
    this.id = row.id;
    this.authorId = row.authorId;
    this.authorUsername = row.authorUsername || null;
    this.reviewerUsername = row.reviewerUsername || null;
    this.codeWord = row.codeWord || null;
    if (row.updatedAt) this.updatedAt = new Date(row.updatedAt).toISOString();
    if (row.createdAt) this.createdAt = new Date(row.createdAt).toISOString();
    if (row.submittedAt)
      this.submittedAt = new Date(row.submittedAt).toISOString();
    if (urls.startThumbnail) this.startThumbnailUrl = urls.startThumbnail;
    if (urls.finishThumbnail) this.finishThumbnailUrl = urls.finishThumbnail;
    this.approvedAt = new Date(row.approvedAt).toISOString();
    this.crosses = row.stitchesRaw.crosses ?? 0;
    this.halfCrosses = row.stitchesRaw.halfCrosses ?? 0;
    this.backstitch = row.stitchesRaw.backstitch ?? 0;
    this.petits = row.stitchesRaw.petits ?? 0;
    this.beads = row.stitchesRaw.beads ?? 0;
    this.stitchesNormalized = row.stitchesNormalized;
    this.startPhotoUrl = urls.start;
    this.finishPhotoUrl = urls.finish;
    if (urls.screenshot) this.sagaScreenshotUrl = urls.screenshot;
  }
}
export class ReportGalleryResponseDto {
  @ApiProperty({ type: () => ReportGalleryItemDto, isArray: true })
  data: ReportGalleryItemDto[];
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() total: number;
}
