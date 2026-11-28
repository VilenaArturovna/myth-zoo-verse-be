import { CommandHandler, QueryHandler } from '@nestjs/cqrs';
import { Result } from '@libs/utils';
import { EmbroideryPhotoService } from './photo.service';
import { EmbroideryImageUpload } from './photo-image.service';
import { EmbroideryCoverType, CoverUploadDto } from './photo.dto';

export class UploadEmbroideryCoverCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly file: EmbroideryImageUpload,
    readonly input: CoverUploadDto,
  ) {}
}
@CommandHandler(UploadEmbroideryCoverCommand)
export class UploadEmbroideryCoverHandler {
  constructor(private readonly photos: EmbroideryPhotoService) {}
  async execute(message: UploadEmbroideryCoverCommand) {
    try {
      return Result.ok(
        await this.photos.upload(
          message.userId,
          message.projectId,
          message.file,
          true,
          message.input,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class UploadEmbroideryProcessPhotoCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly file: EmbroideryImageUpload,
  ) {}
}
@CommandHandler(UploadEmbroideryProcessPhotoCommand)
export class UploadEmbroideryProcessPhotoHandler {
  constructor(private readonly photos: EmbroideryPhotoService) {}
  async execute(message: UploadEmbroideryProcessPhotoCommand) {
    try {
      return Result.ok(
        await this.photos.upload(
          message.userId,
          message.projectId,
          message.file,
          false,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class ChangeEmbroideryCoverTypeCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly type: EmbroideryCoverType,
  ) {}
}
@CommandHandler(ChangeEmbroideryCoverTypeCommand)
export class ChangeEmbroideryCoverTypeHandler {
  constructor(private readonly photos: EmbroideryPhotoService) {}
  async execute(message: ChangeEmbroideryCoverTypeCommand) {
    try {
      return Result.ok(
        await this.photos.changeCover(
          message.userId,
          message.projectId,
          message.type,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class RemoveEmbroideryCoverCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
  ) {}
}
@CommandHandler(RemoveEmbroideryCoverCommand)
export class RemoveEmbroideryCoverHandler {
  constructor(private readonly photos: EmbroideryPhotoService) {}
  async execute(message: RemoveEmbroideryCoverCommand) {
    try {
      return Result.ok(
        await this.photos.removeCover(message.userId, message.projectId),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class RemoveEmbroideryPhotoCommand {
  constructor(
    readonly userId: string,
    readonly projectId: string,
    readonly photoId: string,
  ) {}
}
@CommandHandler(RemoveEmbroideryPhotoCommand)
export class RemoveEmbroideryPhotoHandler {
  constructor(private readonly photos: EmbroideryPhotoService) {}
  async execute(message: RemoveEmbroideryPhotoCommand) {
    try {
      return Result.ok(
        await this.photos.removePhoto(
          message.userId,
          message.projectId,
          message.photoId,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetEmbroideryCoverQuery {
  constructor(
    readonly projectId: string,
    readonly userId?: string,
  ) {}
}
@QueryHandler(GetEmbroideryCoverQuery)
export class GetEmbroideryCoverHandler {
  constructor(private readonly photos: EmbroideryPhotoService) {}
  async execute(message: GetEmbroideryCoverQuery) {
    try {
      return Result.ok(
        await this.photos.cover(message.projectId, message.userId),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export class GetEmbroideryPhotosQuery {
  constructor(
    readonly projectId: string,
    readonly userId?: string,
  ) {}
}
@QueryHandler(GetEmbroideryPhotosQuery)
export class GetEmbroideryPhotosHandler {
  constructor(private readonly photos: EmbroideryPhotoService) {}
  async execute(message: GetEmbroideryPhotosQuery) {
    try {
      return Result.ok(
        await this.photos.photos(message.projectId, message.userId),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export const embroideryPhotoHandlers = [
  UploadEmbroideryCoverHandler,
  UploadEmbroideryProcessPhotoHandler,
  ChangeEmbroideryCoverTypeHandler,
  RemoveEmbroideryCoverHandler,
  RemoveEmbroideryPhotoHandler,
  GetEmbroideryCoverHandler,
  GetEmbroideryPhotosHandler,
];
