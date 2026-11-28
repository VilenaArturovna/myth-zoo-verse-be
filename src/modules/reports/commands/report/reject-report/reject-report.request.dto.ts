import { ReportReviewDecisionRequestDto } from '@modules/reports/dtos/report-review-decision.request.dto';
import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches } from 'class-validator';

export class RejectReportRequestDto extends ReportReviewDecisionRequestDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'Укажите комментарий отклонения' })
  reviewerComment: string;
}
