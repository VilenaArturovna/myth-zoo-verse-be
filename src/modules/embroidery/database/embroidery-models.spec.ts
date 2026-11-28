import knex from 'knex';
import { Model, ValidationError } from 'objection';
import { ModelBase } from '@libs/base-classes';
import { EmbroideryTables, PlatformTables } from '@libs/tables';
import * as entities from './entities';
import { NotificationObjectionOrmEntity } from '@modules/notifications/database/entities/notification.objection.orm-entity';
import { NotificationType } from '@modules/notifications/types';
import {
  EmbroideryProjectStatus,
  EmbroideryTrackingMethod,
  EmbroideryPhotoType,
} from '../types';
import { EMBROIDERY_LIMITS } from '../embroidery.config';

const id = '00000000-0000-4000-8000-000000000001';
const project = {
  userId: id,
  title: 'Проект',
  technique: 'cross',
  trackingMethod: EmbroideryTrackingMethod.stitches,
};
const {
  EmbroideryProjectObjectionOrmEntity: Project,
  EmbroideryEntryObjectionOrmEntity: Entry,
  EmbroideryPhotoObjectionOrmEntity: Photo,
  EmbroideryStatusEventObjectionOrmEntity: StatusEvent,
  EmbroideryLikeObjectionOrmEntity: Like,
} = entities;
const models: (typeof Model)[] = [
  ...Object.values(entities),
  NotificationObjectionOrmEntity,
];

describe('Embroidery Objection models', () => {
  const db = knex({ client: 'pg' });
  afterAll(() => db.destroy());
  it('exports every table model using the existing ModelBase and resolves every relation', () => {
    expect(models.map((m) => m.tableName).sort()).toEqual(
      [...Object.values(EmbroideryTables), PlatformTables.notifications].sort(),
    );
    for (const m of models) {
      expect(m.prototype).toBeInstanceOf(ModelBase);
      expect(m.idColumn).toEqual(m === Like ? ['userId', 'projectId'] : 'id');
      const relations = m.getRelations();
      expect(Object.keys(relations).length).toBeGreaterThan(0);
      for (const relation of Object.values(relations)) {
        expect(relation.relatedModelClass.prototype).toBeInstanceOf(Model);
        expect(relation.ownerProp.cols.length).toBe(
          relation.relatedProp.cols.length,
        );
        expect(relation.relatedModelClass.tableName).not.toMatch(/reports|zoo/);
      }
      expect(() => m.bindKnex(db).query().toKnexQuery().toSQL()).not.toThrow();
    }
  });
  it('compiles project relationships with the correct owner and child columns', () => {
    const Bound = Project.bindKnex(db);
    for (const name of [
      'entries',
      'photos',
      'statusEvents',
      'comments',
      'likes',
    ]) {
      const sql = Bound.relatedQuery(name).for(id).toKnexQuery().toSQL();
      expect(sql.sql).toContain('"projectId" in (?)');
      expect(sql.bindings).toEqual([id]);
    }
    expect(Project.relationMappings.user.relation).toBe(
      Model.BelongsToOneRelation,
    );
    expect(
      entities.EmbroideryWishlistObjectionOrmEntity.relationMappings
        .sourceProject.join.from,
    ).toBe('embroideryWishlist.sourceProjectId');
    expect(
      entities.EmbroideryCommentObjectionOrmEntity.relationMappings.replies
        .relation,
    ).toBe(Model.HasManyRelation);
  });
  it.each(Object.values(EmbroideryProjectStatus))(
    'accepts status %s independently from accounting method',
    (status) => {
      for (const trackingMethod of Object.values(EmbroideryTrackingMethod))
        expect(
          Project.create({ ...project, status, trackingMethod }).status,
        ).toBe(status);
    },
  );
  it('supports unknown plans, initial progress, duplicate titles and progress exceeding the plan', () => {
    const props = {
      ...project,
      totalCrosses: null,
      totalHalfCrosses: null,
      totalPetits: null,
      totalBeads: null,
      totalBackstitch: null,
      initialCrosses: 200,
      initialMinutes: 90,
      initialPercentage: '105.2500',
    };
    const first = Project.create(props),
      second = Project.create(props);
    expect(first.totalCrosses).toBeNull();
    expect(second.title).toBe(first.title);
    expect(first.initialPercentage).toBe('105.2500');
    expect(first).not.toHaveProperty('entries');
  });
  it.each([
    { initialCrosses: -1 },
    { initialCrosses: 1.5 },
    { initialMinutes: -1 },
    { totalCrosses: -1 },
    { totalBeads: 0.5 },
    { colorCount: -1 },
    { initialPercentage: 0.1 },
    { initialPercentage: '-0.01' },
    { initialPercentage: '0.12345' },
    { startedAt: 'not-a-date' },
    { status: 'unknown' },
    { trackingMethod: 'cross' },
    { title: '   ' },
  ])('rejects invalid project values %j', (patch) => {
    expect(() => Project.fromJson({ ...project, ...patch })).toThrow(
      ValidationError,
    );
  });
  it('stores multiple entries on the same calendar date as deltas with optional time', () => {
    const first = Entry.create({
      projectId: id,
      reportDate: '2026-11-28',
      deltaCrosses: 150,
      deltaPercentage: '0.1000',
    });
    const second = Entry.create({
      projectId: id,
      reportDate: '2026-11-28',
      minutes: null,
    });
    expect(first.reportDate).toBe(second.reportDate);
    expect(first.deltaCrosses).toBe(150);
    expect(second.minutes).toBeNull();
    expect(() => Entry.fromJson({ ...first, deltaCrosses: -1 })).toThrow(
      ValidationError,
    );
    expect(() => Entry.fromJson({ ...first, minutes: 0.5 })).toThrow(
      ValidationError,
    );
  });
  it('supports an initial completed event and an effective date different from creation time', () => {
    const event = StatusEvent.create({
      projectId: id,
      previousStatus: null,
      newStatus: EmbroideryProjectStatus.completed,
      effectiveDate: '2020-01-01',
      sequence: 0,
    });
    expect(event.previousStatus).toBeNull();
    expect(event.effectiveDate).toBe('2020-01-01');
  });
  it('validates image metadata without report attachments or signed URLs', () => {
    const photo = {
      projectId: id,
      type: EmbroideryPhotoType.process,
      slot: 1 as const,
      imageKey: 'private/image',
      thumbnailKey: 'private/thumb',
      mimeType: 'image/webp' as const,
      sizeBytes: 1024,
      width: 100,
      height: 200,
    };
    expect(Photo.create(photo).thumbnailKey).toBe('private/thumb');
    for (const patch of [
      { mimeType: 'image/heic' },
      { sourceSizeBytes: 5242881 },
      { width: 0 },
      { slot: 4 },
    ])
      expect(() => Photo.fromJson({ ...photo, ...patch })).toThrow(
        ValidationError,
      );
    expect(Photo.jsonSchema.properties).not.toHaveProperty('entryId');
    expect(Photo.jsonSchema.properties).not.toHaveProperty('url');
  });
  it('keeps the module independent of game reports and makes notifications extensible', () => {
    for (const m of models) {
      expect(Object.keys(m.jsonSchema.properties)).not.toEqual(
        expect.arrayContaining(['reportId']),
      );
      expect(m.jsonSchema.properties).not.toHaveProperty('totalStitches');
    }
    for (const type of [
      ...Object.values(NotificationType),
      'game.future.event',
    ])
      expect(
        NotificationObjectionOrmEntity.create({ recipientId: id, type }).type,
      ).toBe(type);
  });
  it('provides explicit active/trash/expiry filters without hiding trashed rows needed for restoration', () => {
    const Bound = Project.bindKnex(db);
    expect(
      Bound.query().modify('notDeleted').toKnexQuery().toSQL().sql,
    ).toContain('"embroideryProjects"."deletedAt" is null');
    expect(Bound.query().modify('trashed').toKnexQuery().toSQL().sql).toContain(
      '"embroideryProjects"."deletedAt" is not null',
    );
    const cutoff = '2026-10-29T00:00:00Z';
    const expiry = Bound.query()
      .modify('expiredTrash', cutoff)
      .toKnexQuery()
      .toSQL();
    expect(expiry.sql).toContain('"embroideryProjects"."deletedAt" <= ?');
    expect(expiry.bindings).toEqual([cutoff]);
    expect(Bound.query().toKnexQuery().toSQL().sql).not.toContain('where');
  });
  it('configures separate free limits and unrestricted completion/wishlist', () => {
    for (const status of Object.values(EmbroideryProjectStatus))
      expect(EMBROIDERY_LIMITS.freeProjectsPerStatus[status]).toBe(
        status === EmbroideryProjectStatus.completed ? null : 5,
      );
    expect(EMBROIDERY_LIMITS.wishlist).toBeNull();
    expect(EMBROIDERY_LIMITS.trashRetentionDays).toBe(30);
  });
});
