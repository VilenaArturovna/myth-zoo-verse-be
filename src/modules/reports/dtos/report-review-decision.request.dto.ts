import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
export class ReportReviewDecisionRequestDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Идентификатор текущего назначения из ответа очереди',
  })
  @IsUUID()
  reviewAssignmentId: string;
}
