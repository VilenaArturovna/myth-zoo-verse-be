import { EmbroideryLimitsService } from './embroidery-limits.service';
import { CommandHandler, QueryHandler } from '@nestjs/cqrs';
import { Result } from '@libs/utils';
import {
  CreateEmbroideryProjectDto,
  PatchEmbroideryProjectDto,
  EmbroideryListDto,
  DesignerListDto,
} from './embroidery.dto';
import { EmbroideryProjectService } from './embroidery-project.service';
import { EmbroideryDesignerService } from './embroidery-designer.service';

export class CreateEmbroideryProjectCommand {
  constructor(
    readonly userId: string,
    readonly input: CreateEmbroideryProjectDto,
  ) {}
}
@CommandHandler(CreateEmbroideryProjectCommand)
export class CreateEmbroideryProjectHandler {
  constructor(private readonly projects: EmbroideryProjectService) {}
  async execute(message: CreateEmbroideryProjectCommand) {
    try {
      return Result.ok(
        await this.projects.create(message.userId, message.input),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class PatchEmbroideryProjectCommand {
  constructor(
    readonly userId: string,
    readonly id: string,
    readonly input: PatchEmbroideryProjectDto,
  ) {}
}
@CommandHandler(PatchEmbroideryProjectCommand)
export class PatchEmbroideryProjectHandler {
  constructor(private readonly projects: EmbroideryProjectService) {}
  async execute(message: PatchEmbroideryProjectCommand) {
    try {
      return Result.ok(
        await this.projects.update(message.userId, message.id, message.input),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class CreateEmbroideryDesignerCommand {
  constructor(readonly name: string) {}
}
@CommandHandler(CreateEmbroideryDesignerCommand)
export class CreateEmbroideryDesignerHandler {
  constructor(private readonly designers: EmbroideryDesignerService) {}
  async execute(message: CreateEmbroideryDesignerCommand) {
    try {
      return Result.ok(await this.designers.create(message.name));
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetOwnEmbroideryProjectsQuery {
  constructor(
    readonly userId: string,
    readonly input: EmbroideryListDto,
  ) {}
}
@QueryHandler(GetOwnEmbroideryProjectsQuery)
export class GetOwnEmbroideryProjectsHandler {
  constructor(private readonly projects: EmbroideryProjectService) {}
  async execute(message: GetOwnEmbroideryProjectsQuery) {
    try {
      return Result.ok(await this.projects.list(message.input, message.userId));
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetOwnEmbroideryProjectQuery {
  constructor(
    readonly userId: string,
    readonly id: string,
  ) {}
}
@QueryHandler(GetOwnEmbroideryProjectQuery)
export class GetOwnEmbroideryProjectHandler {
  constructor(private readonly projects: EmbroideryProjectService) {}
  async execute(message: GetOwnEmbroideryProjectQuery) {
    try {
      return Result.ok(await this.projects.own(message.userId, message.id));
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetEmbroideryCatalogQuery {
  constructor(readonly input: EmbroideryListDto) {}
}
@QueryHandler(GetEmbroideryCatalogQuery)
export class GetEmbroideryCatalogHandler {
  constructor(private readonly projects: EmbroideryProjectService) {}
  async execute(message: GetEmbroideryCatalogQuery) {
    try {
      return Result.ok(await this.projects.list(message.input));
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetPublicEmbroideryProjectQuery {
  constructor(readonly id: string) {}
}
@QueryHandler(GetPublicEmbroideryProjectQuery)
export class GetPublicEmbroideryProjectHandler {
  constructor(private readonly projects: EmbroideryProjectService) {}
  async execute(message: GetPublicEmbroideryProjectQuery) {
    try {
      return Result.ok(await this.projects.publicOne(message.id));
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetEmbroideryDesignersQuery {
  constructor(readonly input: DesignerListDto) {}
}
@QueryHandler(GetEmbroideryDesignersQuery)
export class GetEmbroideryDesignersHandler {
  constructor(private readonly designers: EmbroideryDesignerService) {}
  async execute(message: GetEmbroideryDesignersQuery) {
    try {
      return Result.ok(await this.designers.list(message.input));
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetOwnEmbroideryProjectsSummaryQuery {
  constructor(readonly userId: string) {}
}
@QueryHandler(GetOwnEmbroideryProjectsSummaryQuery)
export class GetOwnEmbroideryProjectsSummaryHandler {
  constructor(private readonly limits: EmbroideryLimitsService) {}
  async execute(message: GetOwnEmbroideryProjectsSummaryQuery) {
    try {
      return Result.ok(await this.limits.summary(message.userId));
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export const embroideryHandlers = [
  GetOwnEmbroideryProjectsSummaryHandler,
  CreateEmbroideryProjectHandler,
  PatchEmbroideryProjectHandler,
  CreateEmbroideryDesignerHandler,
  GetOwnEmbroideryProjectsHandler,
  GetOwnEmbroideryProjectHandler,
  GetEmbroideryCatalogHandler,
  GetPublicEmbroideryProjectHandler,
  GetEmbroideryDesignersHandler,
];
