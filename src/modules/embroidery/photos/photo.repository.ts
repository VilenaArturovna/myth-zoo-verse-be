import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Model } from 'objection';
import { Knex } from 'knex';
import { EmbroideryProjectRepository } from '../database/embroidery-project.repository';
import {
  EmbroideryPhotoObjectionOrmEntity as Photo,
  EmbroideryProjectObjectionOrmEntity as Project,
} from '../database/entities';
import {
  EmbroideryPhotoType as Type,
  EmbroideryProjectStatus as Status,
} from '../types';
import { EmbroideryPhotoCleanupRepository } from './photo-cleanup.repository';
import { CoverUploadDto, PhotoRecord } from './photo.dto';

@Injectable()
export class EmbroideryPhotoRepository {
  constructor(
    private readonly projects: EmbroideryProjectRepository,
    private readonly garbage: EmbroideryPhotoCleanupRepository,
  ) {}
  async ownerProject(userId: string, projectId: string) {
    const row = await Project.query()
      .select('id')
      .where({ id: projectId, userId })
      .whereNull('deletedAt')
      .first();
    if (!row) throw new NotFoundException('Проект не найден');
  }
  async read(projectId: string, userId?: string): Promise<PhotoRecord[]> {
    return Model.knex().transaction(
      async (trx) => {
        const project = await Project.query(trx)
          .select('id')
          .where('id', projectId)
          .whereNull('deletedAt')
          .where((q) => {
            q.where('visibility', 'public');
            if (userId) q.orWhere('userId', userId);
          })
          .first();
        if (!project) throw new NotFoundException('Проект не найден');
        return Photo.query(trx)
          .where({ projectId })
          .orderBy('uploadedAt', 'asc')
          .orderBy('id', 'asc') as unknown as PhotoRecord[];
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }
  async stage(
    userId: string,
    projectId: string,
    token: string,
    keys: string[],
  ) {
    await this.projects.transaction(async (trx) => {
      await this.projects.lockOwn(trx, userId, projectId);
      await this.garbage.stage(trx, projectId, token, keys);
    });
  }
  async publish(
    userId: string,
    projectId: string,
    values: Omit<
      PhotoRecord,
      'slot' | 'type' | 'uploadedAt' | 'createdAt' | 'updatedAt'
    >,
    cover: boolean,
    input: CoverUploadDto,
  ) {
    return this.projects.transaction(async (trx) => {
      const project = await this.projects.lockOwn(trx, userId, projectId);
      const keys = [values.imageKey, values.thumbnailKey];
      if (!(await this.garbage.reserveForPublish(trx, values.id, keys)))
        throw new ConflictException('Срок загрузки истёк; повторите загрузку');
      const current = await Photo.query(trx)
        .where({ projectId })
        .orderBy('uploadedAt', 'asc')
        .orderBy('id', 'asc');
      const candidates = current.filter((p) =>
        cover ? p.slot === 0 : p.slot > 0,
      );
      const replaced =
        cover || candidates.length >= 3 ? candidates[0] : undefined;
      const availableSlots = [1, 2, 3] as const;
      const slot: 0 | 1 | 2 | 3 = cover
        ? 0
        : (replaced?.slot ??
          availableSlots.find((n) => !candidates.some((p) => p.slot === n)));
      const type = cover
        ? (input.type ??
          (project.status === Status.completed
            ? Type.personal
            : Type.manufacturer))
        : Type.process;
      if (replaced) await this.detach(trx, projectId, [replaced]);
      const now = (await trx.raw('SELECT clock_timestamp() AS now')).rows[0]
        .now;
      const row = await Photo.query(trx)
        .insert({
          ...values,
          slot,
          type: type as Type,
          uploadedAt: new Date(now).toISOString(),
        })
        .returning('*');
      await this.garbage.published(trx, values.id, keys);
      return row as unknown as PhotoRecord;
    });
  }
  private async detach(
    trx: Knex.Transaction,
    projectId: string,
    photos: { id: string; imageKey: string; thumbnailKey: string }[],
  ) {
    if (!photos.length) return;
    await this.garbage.enqueue(
      trx,
      projectId,
      photos.flatMap((p) => [p.imageKey, p.thumbnailKey]),
    );
    await Photo.query(trx)
      .where({ projectId })
      .whereIn(
        'id',
        photos.map((p) => p.id),
      )
      .delete();
  }
  async changeCover(userId: string, projectId: string, type: Type) {
    return this.projects.transaction(async (trx) => {
      await this.projects.lockOwn(trx, userId, projectId);
      const row = await Photo.query(trx).where({ projectId, slot: 0 }).first();
      if (!row) throw new NotFoundException('Обложка отсутствует');
      return Photo.query(trx).patchAndFetchById(row.id, {
        type,
        updatedAt: new Date().toISOString(),
      }) as unknown as PhotoRecord;
    });
  }
  async remove(userId: string, projectId: string, photoId?: string) {
    await this.projects.transaction(async (trx) => {
      await this.projects.lockOwn(trx, userId, projectId);
      const q = Photo.query(trx).where({ projectId });
      if (photoId) q.where('id', photoId).where('slot', '>', 0);
      else q.where('slot', 0);
      const row = await q.first();
      if (!row) {
        if (photoId) throw new NotFoundException('Фотография не найдена');
        return;
      }
      await this.detach(trx, projectId, [row]);
    });
  }
  // Future trash lifecycle calls this BEFORE deleting its project row. Soft deletion never calls it.
  async detachForPurge(userId: string, projectId: string) {
    await this.projects.transaction(async (trx) => {
      const row = await Project.query(trx)
        .select('id')
        .where({ id: projectId, userId })
        .whereNotNull('deletedAt')
        .forUpdate()
        .first();
      if (!row) throw new NotFoundException('Проект в корзине не найден');
      const photos = await Photo.query(trx).where({ projectId });
      await this.detach(trx, projectId, photos);
    });
  }
}
