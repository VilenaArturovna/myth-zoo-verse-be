import { CommandHandler, QueryHandler } from '@nestjs/cqrs';
import { Result } from '@libs/utils';
import { EmbroideryEntryService } from './entry.service';
import {
  CreateEmbroideryEntryDto,
  PatchEmbroideryEntryDto,
  EntryTimeZoneDto,
  EntryListDto,
} from './entry.dto';

export class CreateEmbroideryEntryCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly input: CreateEmbroideryEntryDto,
  ) {}
}
@CommandHandler(CreateEmbroideryEntryCommand)
export class CreateEmbroideryEntryHandler {
  constructor(private readonly entries: EmbroideryEntryService) {}
  async execute(message: CreateEmbroideryEntryCommand) {
    try {
      return Result.ok(
        await this.entries.create(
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

export class PatchEmbroideryEntryCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly entryId: string,
    readonly input: PatchEmbroideryEntryDto,
  ) {}
}
@CommandHandler(PatchEmbroideryEntryCommand)
export class PatchEmbroideryEntryHandler {
  constructor(private readonly entries: EmbroideryEntryService) {}
  async execute(message: PatchEmbroideryEntryCommand) {
    try {
      return Result.ok(
        await this.entries.update(
          message.userId,
          message.projectId,
          message.entryId,
          message.input,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class DeleteEmbroideryEntryCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly entryId: string,
    readonly input: EntryTimeZoneDto,
  ) {}
}
@CommandHandler(DeleteEmbroideryEntryCommand)
export class DeleteEmbroideryEntryHandler {
  constructor(private readonly entries: EmbroideryEntryService) {}
  async execute(message: DeleteEmbroideryEntryCommand) {
    try {
      return Result.ok(
        await this.entries.remove(
          message.userId,
          message.projectId,
          message.entryId,
          message.input,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetEmbroideryEntriesQuery {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly input: EntryListDto,
  ) {}
}
@QueryHandler(GetEmbroideryEntriesQuery)
export class GetEmbroideryEntriesHandler {
  constructor(private readonly entries: EmbroideryEntryService) {}
  async execute(message: GetEmbroideryEntriesQuery) {
    try {
      return Result.ok(
        await this.entries.list(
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

export class GetEmbroideryEntryQuery {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly entryId: string,
  ) {}
}
@QueryHandler(GetEmbroideryEntryQuery)
export class GetEmbroideryEntryHandler {
  constructor(private readonly entries: EmbroideryEntryService) {}
  async execute(message: GetEmbroideryEntryQuery) {
    try {
      return Result.ok(
        await this.entries.one(
          message.userId,
          message.projectId,
          message.entryId,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export const embroideryEntryHandlers = [
  CreateEmbroideryEntryHandler,
  PatchEmbroideryEntryHandler,
  DeleteEmbroideryEntryHandler,
  GetEmbroideryEntriesHandler,
  GetEmbroideryEntryHandler,
];
