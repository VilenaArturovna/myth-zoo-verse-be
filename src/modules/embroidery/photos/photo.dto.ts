import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, ValidateIf } from 'class-validator';
import { EmbroideryPhotoType, EmbroideryPhotoMimeType } from '../types';

export enum EmbroideryCoverType {
  manufacturer = 'manufacturer',
  personal = 'personal',
}
export class CoverUploadDto {
  @ApiPropertyOptional({ enum: EmbroideryCoverType })
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(EmbroideryCoverType)
  type?: EmbroideryCoverType;
}
export class CoverTypeDto {
  @ApiProperty({ enum: EmbroideryCoverType })
  @IsEnum(EmbroideryCoverType)
  type: EmbroideryCoverType;
}
export interface PhotoRecord {
  id: string;
  projectId: string;
  slot: number;
  type: EmbroideryPhotoType;
  imageKey: string;
  thumbnailKey: string;
  mimeType: EmbroideryPhotoMimeType;
  sizeBytes: number;
  width: number;
  height: number;
  sourceSizeBytes?: number;
  thumbnailSizeBytes?: number;
  thumbnailWidth?: number;
  thumbnailHeight?: number;
  uploadedAt: string | Date;
  createdAt: string | Date;
  updatedAt: string | Date;
}
export class EmbroideryPhotoDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: EmbroideryPhotoType }) type: EmbroideryPhotoType;
  @ApiProperty() mimeType: string;
  @ApiProperty() sizeBytes: number;
  @ApiProperty() width: number;
  @ApiProperty() height: number;
  @ApiPropertyOptional() thumbnailWidth?: number;
  @ApiPropertyOptional() thumbnailHeight?: number;
  @ApiProperty({ format: 'date-time' }) uploadedAt: string;
  @ApiProperty({ format: 'date-time' }) createdAt: string;
  @ApiProperty({ format: 'date-time' }) updatedAt: string;
  @ApiProperty() url: string;
  @ApiProperty() thumbnailUrl: string;
  @ApiProperty() expiresIn: number;
  constructor(
    row: PhotoRecord,
    url: string,
    thumbnailUrl: string,
    expiresIn: number,
  ) {
    this.id = row.id;
    this.type = row.type;
    this.mimeType = row.mimeType;
    this.sizeBytes = row.sizeBytes;
    this.width = row.width;
    this.height = row.height;
    this.thumbnailWidth = row.thumbnailWidth;
    this.thumbnailHeight = row.thumbnailHeight;
    this.uploadedAt = new Date(row.uploadedAt).toISOString();
    this.createdAt = new Date(row.createdAt).toISOString();
    this.updatedAt = new Date(row.updatedAt).toISOString();
    this.url = url;
    this.thumbnailUrl = thumbnailUrl;
    this.expiresIn = expiresIn;
  }
}
