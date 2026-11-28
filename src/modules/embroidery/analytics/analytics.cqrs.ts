import { QueryHandler } from '@nestjs/cqrs';
import { Result } from '@libs/utils';
import { EmbroideryStatisticsService } from './statistics.service';
import { EmbroideryForecastService } from './forecast.service';
import { AnalyticsTimeZoneDto, StatisticsRequestDto } from './analytics.dto';

export class GetEmbroideryProgressQuery {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly input: AnalyticsTimeZoneDto,
  ) {}
}
@QueryHandler(GetEmbroideryProgressQuery)
export class GetEmbroideryProgressHandler {
  constructor(private readonly statistics: EmbroideryStatisticsService) {}
  async execute(message: GetEmbroideryProgressQuery) {
    try {
      return Result.ok(
        await this.statistics.progress(
          message.userId,
          message.projectId,
          message.input,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetEmbroideryProjectStatisticsQuery {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly input: StatisticsRequestDto,
  ) {}
}
@QueryHandler(GetEmbroideryProjectStatisticsQuery)
export class GetEmbroideryProjectStatisticsHandler {
  constructor(private readonly statistics: EmbroideryStatisticsService) {}
  async execute(message: GetEmbroideryProjectStatisticsQuery) {
    try {
      return Result.ok(
        await this.statistics.project(
          message.userId,
          message.projectId,
          message.input,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetEmbroideryForecastQuery {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly input: AnalyticsTimeZoneDto,
  ) {}
}
@QueryHandler(GetEmbroideryForecastQuery)
export class GetEmbroideryForecastHandler {
  constructor(private readonly forecasts: EmbroideryForecastService) {}
  async execute(message: GetEmbroideryForecastQuery) {
    try {
      return Result.ok(
        await this.forecasts.project(
          message.userId,
          message.projectId,
          message.input,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetMyEmbroideryStatisticsQuery {
  constructor(
    readonly userId: string,
    readonly input: StatisticsRequestDto,
  ) {}
}
@QueryHandler(GetMyEmbroideryStatisticsQuery)
export class GetMyEmbroideryStatisticsHandler {
  constructor(private readonly statistics: EmbroideryStatisticsService) {}
  async execute(message: GetMyEmbroideryStatisticsQuery) {
    try {
      return Result.ok(await this.statistics.my(message.userId, message.input));
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export const embroideryAnalyticsHandlers = [
  GetEmbroideryProgressHandler,
  GetEmbroideryProjectStatisticsHandler,
  GetEmbroideryForecastHandler,
  GetMyEmbroideryStatisticsHandler,
];
