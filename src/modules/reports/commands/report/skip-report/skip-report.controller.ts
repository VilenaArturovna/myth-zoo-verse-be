import { Body } from '@nestjs/common';
import { ReportReviewDecisionRequestDto } from '@modules/reports/dtos/report-review-decision.request.dto';
import { MyId } from '@src/common';
import { UseGuards } from '@nestjs/common';
import { ReportReviewerGuard } from '@modules/reports/guards/report-reviewer.guard';
import { Controller, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { routes } from '@libs/routes';
import { Result } from '@libs/utils';
import { ExceptionBase } from '@libs/base-classes';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SkipReportCommand } from './skip-report.command';
import { ReportReviewResponseDto } from '@modules/reports/dtos';
import { ReportEntity } from '@modules/reports/domain';

@ApiTags('reports/report')
@UseGuards(ReportReviewerGuard)
@Controller()
export class SkipReportController {
  constructor(private readonly commandBus: CommandBus) {}

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Skip report' })
  @ApiOkResponse({ type: () => ReportReviewResponseDto })
  @Patch(routes.reports.skip)
  async skipReport(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReportReviewDecisionRequestDto,
    @MyId() reviewerId: string,
  ): Promise<ReportReviewResponseDto> {
    const command = new SkipReportCommand({
      payload: { id, reviewerId, reviewAssignmentId: body.reviewAssignmentId },
    });

    const result: Result<ReportEntity, ExceptionBase> =
      await this.commandBus.execute(command);

    return result
      .mapValue((entity) => new ReportReviewResponseDto(entity))
      .unwrap();
  }
}
