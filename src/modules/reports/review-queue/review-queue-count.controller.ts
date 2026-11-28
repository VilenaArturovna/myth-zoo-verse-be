import { Controller, Get, UseGuards } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { routes } from '@libs/routes';
import { Result } from '@libs/utils';
import { MyId } from '@src/common';
import { ReportReviewerGuard } from '../guards/report-reviewer.guard';
import { ReviewQueueCountDto } from './review-queue-count.dto';
import { GetReviewQueueCountQuery } from './review-queue-count.query';

@ApiTags('reports/report')
@ApiBearerAuth()
@UseGuards(ReportReviewerGuard)
@Controller()
export class ReviewQueueCountController {
  constructor(private readonly queries: QueryBus) {}

  @Get(routes.reports.reviewQueueCount)
  @ApiOperation({
    summary: 'Количество доступных отчётов для reviewer или admin',
    description:
      'Доступные pending без пропусков текущего круга плюс собственное действующее назначение. Только чтение; просроченные назначения и круги пропусков не изменяются.',
  })
  @ApiOkResponse({ type: ReviewQueueCountDto })
  @ApiUnauthorizedResponse({ description: 'Требуется авторизация' })
  @ApiForbiddenResponse({ description: 'Требуется роль reviewer или admin' })
  async count(@MyId() reviewerId: string): Promise<ReviewQueueCountDto> {
    const result: Result<ReviewQueueCountDto> = await this.queries.execute(
      new GetReviewQueueCountQuery({ params: { reviewerId } }),
    );
    return result.unwrap();
  }
}
