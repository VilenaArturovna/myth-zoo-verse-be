import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { MyId } from '@src/common';
import {
  AnalyticsTimeZoneDto,
  StatisticsRequestDto,
  ProgressResponseDto,
  StatisticsResponseDto,
  ForecastResponseDto,
} from './analytics.dto';
import {
  GetEmbroideryProgressQuery,
  GetEmbroideryProjectStatisticsQuery,
  GetEmbroideryForecastQuery,
  GetMyEmbroideryStatisticsQuery,
} from './analytics.cqrs';

@ApiTags('embroidery/statistics')
@ApiBearerAuth()
@Controller('embroidery')
export class EmbroideryAnalyticsController {
  constructor(private readonly queries: QueryBus) {}
  @Get('projects/:id/progress')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ProgressResponseDto })
  async progress(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) projectId: string,
    @Query() input: AnalyticsTimeZoneDto,
  ): Promise<ProgressResponseDto> {
    return (
      await this.queries.execute(
        new GetEmbroideryProgressQuery(userId, projectId, input),
      )
    ).unwrap();
  }
  @Get('projects/:id/statistics')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: StatisticsResponseDto })
  async project(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) projectId: string,
    @Query() input: StatisticsRequestDto,
  ): Promise<StatisticsResponseDto> {
    return (
      await this.queries.execute(
        new GetEmbroideryProjectStatisticsQuery(userId, projectId, input),
      )
    ).unwrap();
  }
  @Get('projects/:id/forecast')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ForecastResponseDto })
  async forecast(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) projectId: string,
    @Query() input: AnalyticsTimeZoneDto,
  ): Promise<ForecastResponseDto> {
    return (
      await this.queries.execute(
        new GetEmbroideryForecastQuery(userId, projectId, input),
      )
    ).unwrap();
  }
  @Get('statistics/my')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: StatisticsResponseDto })
  async my(
    @MyId() userId: string,
    @Query() input: StatisticsRequestDto,
  ): Promise<StatisticsResponseDto> {
    return (
      await this.queries.execute(
        new GetMyEmbroideryStatisticsQuery(userId, input),
      )
    ).unwrap();
  }
}
