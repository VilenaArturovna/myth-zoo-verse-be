import { CommandHandler, QueryHandler } from '@nestjs/cqrs';
import { Result } from '@libs/utils';
import { EmbroideryStatusService } from './status.service';
import {
  TransitionStatusDto,
  CompleteProjectDto,
  CorrectStatusEventDto,
} from './status.dto';

export class TransitionEmbroideryStatusCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly input: TransitionStatusDto,
  ) {}
}
@CommandHandler(TransitionEmbroideryStatusCommand)
export class TransitionEmbroideryStatusHandler {
  constructor(private readonly statuses: EmbroideryStatusService) {}
  async execute(message: TransitionEmbroideryStatusCommand) {
    try {
      return Result.ok(
        await this.statuses.transition(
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

export class CompleteEmbroideryProjectCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly input: CompleteProjectDto,
  ) {}
}
@CommandHandler(CompleteEmbroideryProjectCommand)
export class CompleteEmbroideryProjectHandler {
  constructor(private readonly statuses: EmbroideryStatusService) {}
  async execute(message: CompleteEmbroideryProjectCommand) {
    try {
      return Result.ok(
        await this.statuses.complete(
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

export class CorrectEmbroideryStatusEventCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly eventId: string,
    readonly input: CorrectStatusEventDto,
  ) {}
}
@CommandHandler(CorrectEmbroideryStatusEventCommand)
export class CorrectEmbroideryStatusEventHandler {
  constructor(private readonly statuses: EmbroideryStatusService) {}
  async execute(message: CorrectEmbroideryStatusEventCommand) {
    try {
      return Result.ok(
        await this.statuses.correctEvent(
          message.userId,
          message.projectId,
          message.eventId,
          message.input,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetEmbroideryStatusEventsQuery {
  constructor(
    readonly userId: string,
    readonly projectId: string,
  ) {}
}
@QueryHandler(GetEmbroideryStatusEventsQuery)
export class GetEmbroideryStatusEventsHandler {
  constructor(private readonly statuses: EmbroideryStatusService) {}
  async execute(message: GetEmbroideryStatusEventsQuery) {
    try {
      return Result.ok(
        await this.statuses.list(message.userId, message.projectId),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export const embroideryStatusHandlers = [
  TransitionEmbroideryStatusHandler,
  CompleteEmbroideryProjectHandler,
  CorrectEmbroideryStatusEventHandler,
  GetEmbroideryStatusEventsHandler,
];
