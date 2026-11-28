import { ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { ReportEntity } from '@modules/reports/domain';
import { ReportResponseDto } from './report.response.dto';

// Explicit allowlist: new owner/profile fields on the ordinary DTO must never leak here.
const REVIEW_FIELDS = [
  'id',
  'createdAt',
  'updatedAt',
  'codeWord',
  'startPhotoUrl',
  'finishPhotoUrl',
  'sagaScreenshotUrl',
  'userComment',
  'reviewerComment',
  'status',
  'reviewerId',
  'stitchesNormalized',
  'crosses',
  'halfCrosses',
  'backstitch',
  'petits',
  'beads',
] as const;

export class ReportReviewResponseDto extends PickType(
  ReportResponseDto,
  REVIEW_FIELDS,
) {
  @ApiPropertyOptional({
    nullable: true,
    format: 'date-time',
    description: 'Дата последней отправки на проверку',
  })
  submittedAt?: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  reviewExpiresAt?: string;

  @ApiPropertyOptional({ nullable: true, format: 'uuid' })
  reviewAssignmentId?: string;

  constructor(entity: ReportEntity) {
    super();
    const report = new ReportResponseDto(entity);
    for (const key of REVIEW_FIELDS) this[key] = report[key] as never;
    this.submittedAt = entity.getCopiedProps().submittedAt?.ISOString;
    this.reviewAssignmentId = entity.getCopiedProps().reviewAssignmentId?.value;
    this.reviewExpiresAt = entity.getCopiedProps().reviewExpiresAt?.ISOString;
  }
}
