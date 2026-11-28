import { ReportEntity } from '@modules/reports/domain';
import { ReportStatus } from '@modules/reports/types';
import { ReadDaoBase, ExceptionBase } from '@libs/base-classes';
import { Result } from '@libs/utils';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { GetNextReportQuery } from '@modules/reports/queries';

export class GetNextReportDaoModel {
  @ApiProperty()
  id: string;

  @ApiProperty({
    format: 'date-time',
    description: 'Дата получения кодового слова',
  })
  createdAt: string;

  @ApiPropertyOptional({
    nullable: true,
    format: 'date-time',
    description: 'Дата последней отправки на проверку',
  })
  submittedAt?: string;

  @ApiProperty()
  codeWord: string;

  @ApiProperty()
  stitchesNormalized: number;

  @ApiPropertyOptional({ nullable: true })
  crosses?: number;

  @ApiPropertyOptional({ nullable: true })
  halfCrosses?: number;

  @ApiPropertyOptional({ nullable: true })
  backstitch?: number;

  @ApiPropertyOptional({ nullable: true })
  petits?: number;

  @ApiPropertyOptional({ nullable: true })
  beads?: number;

  @ApiPropertyOptional({ nullable: true })
  startPhotoKey?: string;

  @ApiPropertyOptional({ nullable: true })
  finishPhotoKey?: string;

  @ApiPropertyOptional({ nullable: true })
  sagaScreenshotKey?: string;

  @ApiPropertyOptional({ nullable: true })
  userComment?: string;
  @ApiProperty({ enum: ReportStatus })
  status: ReportStatus;

  @ApiPropertyOptional({ nullable: true })
  reviewerId?: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  reviewExpiresAt?: string;

  @ApiPropertyOptional({ nullable: true, format: 'uuid' })
  reviewAssignmentId?: string;

  constructor(entity: ReportEntity) {
    const props = entity.getCopiedProps();
    this.id = props.id.value;
    this.createdAt = props.createdAt.ISOString;
    this.submittedAt = props.submittedAt?.ISOString;
    this.codeWord = props.codeWord.word;
    this.stitchesNormalized = props.stitchesNormalized;
    this.crosses = props.stitchesRaw.crosses;
    this.halfCrosses = props.stitchesRaw.halfCrosses;
    this.backstitch = props.stitchesRaw.backstitch;
    this.petits = props.stitchesRaw.petits;
    this.beads = props.stitchesRaw.beads;
    this.startPhotoKey = props.startPhotoKey?.value;
    this.finishPhotoKey = props.finishPhotoKey?.value;
    this.sagaScreenshotKey = props.sagaScreenshotKey?.value;
    this.userComment = props.userComment;
    this.status = props.status;
    this.reviewerId = props.reviewerId?.value;
    this.reviewAssignmentId = entity.getCopiedProps().reviewAssignmentId?.value;
    this.reviewExpiresAt = props.reviewExpiresAt?.ISOString;
  }
}

export abstract class GetNextReportReadDao extends ReadDaoBase<
  GetNextReportDaoModel,
  GetNextReportQuery
> {
  abstract query(
    query: GetNextReportQuery,
  ): Promise<Result<GetNextReportDaoModel, ExceptionBase>>;
}
