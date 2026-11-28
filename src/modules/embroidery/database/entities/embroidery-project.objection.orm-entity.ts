import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { EmbroideryTables } from '@libs/tables';
import {
  EmbroideryProjectStatus,
  EmbroideryTrackingMethod,
  EmbroideryVisibility,
  EmbroideryPatternType,
  EmbroideryDecimal,
} from '@modules/embroidery/types';
import {
  uuid,
  text,
  integer,
  decimal,
  date,
  timestamp,
  nullable,
  enumeration,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { UserObjectionOrmEntity } from '@modules/users/database/entities/user/user.objection.orm-entity';
import { EmbroideryDesignerObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-designer.objection.orm-entity';
import { EmbroideryStatusEventObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-status-event.objection.orm-entity';
import { EmbroideryEntryObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-entry.objection.orm-entity';
import { EmbroideryPhotoObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-photo.objection.orm-entity';
import { EmbroideryLikeObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-like.objection.orm-entity';
import { EmbroideryCommentObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-comment.objection.orm-entity';
import { EmbroideryComplaintObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-complaint.objection.orm-entity';

export interface EmbroideryProjectOrmEntityProps {
  userId: string;
  designerId?: string | null;
  title: string;
  article?: string | null;
  technique?: string | null;
  trackingMethod: EmbroideryTrackingMethod;
  status?: EmbroideryProjectStatus;
  description?: string | null;
  notes?: string | null;
  visibility?: EmbroideryVisibility;
  startedAt?: string | null;
  completedAt?: string | null;
  completedYear?: number | null;
  completedMonth?: number | null;
  deletedAt?: string | null;
  isPinned?: boolean;
  pinnedPosition?: number | null;
  chartWidth?: number | null;
  chartHeight?: number | null;
  colorCount?: number | null;
  finishedWidthCm?: EmbroideryDecimal | null;
  finishedHeightCm?: EmbroideryDecimal | null;
  fabricCount?: EmbroideryDecimal | null;
  fabricType?: string | null;
  fabricColor?: string | null;
  threadManufacturer?: string | null;
  patternType?: EmbroideryPatternType | null;
  totalCrosses?: number | null;
  initialCrosses?: number;
  totalHalfCrosses?: number | null;
  initialHalfCrosses?: number;
  totalPetits?: number | null;
  initialPetits?: number;
  totalBeads?: number | null;
  initialBeads?: number;
  totalBackstitch?: number | null;
  initialBackstitch?: number;
  initialPercentage?: EmbroideryDecimal;
  initialMinutes?: number;
}

export class EmbroideryProjectObjectionOrmEntity
  extends ModelBase
  implements EmbroideryProjectOrmEntityProps
{
  static tableName = EmbroideryTables.projects;
  static idColumn = 'id';
  userId: string;
  designerId?: string | null;
  title: string;
  article?: string | null;
  technique?: string | null;
  trackingMethod: EmbroideryTrackingMethod;
  status?: EmbroideryProjectStatus;
  description?: string | null;
  notes?: string | null;
  visibility?: EmbroideryVisibility;
  startedAt?: string | null;
  completedAt?: string | null;
  completedYear?: number | null;
  completedMonth?: number | null;
  deletedAt?: string | null;
  isPinned?: boolean;
  pinnedPosition?: number | null;
  chartWidth?: number | null;
  chartHeight?: number | null;
  colorCount?: number | null;
  finishedWidthCm?: EmbroideryDecimal | null;
  finishedHeightCm?: EmbroideryDecimal | null;
  fabricCount?: EmbroideryDecimal | null;
  fabricType?: string | null;
  fabricColor?: string | null;
  threadManufacturer?: string | null;
  patternType?: EmbroideryPatternType | null;
  totalCrosses?: number | null;
  initialCrosses?: number;
  totalHalfCrosses?: number | null;
  initialHalfCrosses?: number;
  totalPetits?: number | null;
  initialPetits?: number;
  totalBeads?: number | null;
  initialBeads?: number;
  totalBackstitch?: number | null;
  initialBackstitch?: number;
  initialPercentage?: EmbroideryDecimal;
  initialMinutes?: number;
  user?: UserObjectionOrmEntity;
  designer?: EmbroideryDesignerObjectionOrmEntity;
  statusEvents?: EmbroideryStatusEventObjectionOrmEntity[];
  entries?: EmbroideryEntryObjectionOrmEntity[];
  photos?: EmbroideryPhotoObjectionOrmEntity[];
  likes?: EmbroideryLikeObjectionOrmEntity[];
  comments?: EmbroideryCommentObjectionOrmEntity[];
  complaints?: EmbroideryComplaintObjectionOrmEntity[];
  static create(props: EmbroideryProjectOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: ['userId', 'title', 'trackingMethod'],
      properties: {
        ...baseProperties,
        userId: uuid,
        designerId: nullable(uuid),
        title: text,
        article: nullable(text),
        technique: nullable(text),
        trackingMethod: enumeration(EmbroideryTrackingMethod),
        status: enumeration(EmbroideryProjectStatus),
        description: nullable({ type: 'string' }),
        notes: nullable({ type: 'string' }),
        visibility: enumeration(EmbroideryVisibility),
        startedAt: nullable(date),
        completedAt: nullable(date),
        completedYear: nullable({ type: 'integer', minimum: 1, maximum: 9999 }),
        completedMonth: nullable({ type: 'integer', minimum: 1, maximum: 12 }),
        deletedAt: nullable(timestamp),
        isPinned: { type: 'boolean' },
        pinnedPosition: nullable(integer),
        chartWidth: nullable(integer),
        chartHeight: nullable(integer),
        colorCount: nullable(integer),
        finishedWidthCm: nullable(decimal),
        finishedHeightCm: nullable(decimal),
        fabricCount: nullable(decimal),
        fabricType: nullable(text),
        fabricColor: nullable(text),
        threadManufacturer: nullable(text),
        patternType: nullable(enumeration(EmbroideryPatternType)),
        totalCrosses: nullable(integer),
        initialCrosses: integer,
        totalHalfCrosses: nullable(integer),
        initialHalfCrosses: integer,
        totalPetits: nullable(integer),
        initialPetits: integer,
        totalBeads: nullable(integer),
        initialBeads: integer,
        totalBackstitch: nullable(integer),
        initialBackstitch: integer,
        initialPercentage: decimal,
        initialMinutes: integer,
      },
    };
  }
  static get relationMappings(): RelationMappings {
    return {
      user: {
        relation: Model.BelongsToOneRelation,
        modelClass: UserObjectionOrmEntity,
        join: {
          from: `${this.tableName}.userId`,
          to: `${UserObjectionOrmEntity.tableName}.id`,
        },
      },
      designer: {
        relation: Model.BelongsToOneRelation,
        modelClass: EmbroideryDesignerObjectionOrmEntity,
        join: {
          from: `${this.tableName}.designerId`,
          to: `${EmbroideryDesignerObjectionOrmEntity.tableName}.id`,
        },
      },
      statusEvents: {
        relation: Model.HasManyRelation,
        modelClass: EmbroideryStatusEventObjectionOrmEntity,
        join: {
          from: `${this.tableName}.id`,
          to: `${EmbroideryStatusEventObjectionOrmEntity.tableName}.projectId`,
        },
      },
      entries: {
        relation: Model.HasManyRelation,
        modelClass: EmbroideryEntryObjectionOrmEntity,
        join: {
          from: `${this.tableName}.id`,
          to: `${EmbroideryEntryObjectionOrmEntity.tableName}.projectId`,
        },
      },
      photos: {
        relation: Model.HasManyRelation,
        modelClass: EmbroideryPhotoObjectionOrmEntity,
        join: {
          from: `${this.tableName}.id`,
          to: `${EmbroideryPhotoObjectionOrmEntity.tableName}.projectId`,
        },
      },
      likes: {
        relation: Model.HasManyRelation,
        modelClass: EmbroideryLikeObjectionOrmEntity,
        join: {
          from: `${this.tableName}.id`,
          to: `${EmbroideryLikeObjectionOrmEntity.tableName}.projectId`,
        },
      },
      comments: {
        relation: Model.HasManyRelation,
        modelClass: EmbroideryCommentObjectionOrmEntity,
        join: {
          from: `${this.tableName}.id`,
          to: `${EmbroideryCommentObjectionOrmEntity.tableName}.projectId`,
        },
      },
      complaints: {
        relation: Model.HasManyRelation,
        modelClass: EmbroideryComplaintObjectionOrmEntity,
        join: {
          from: `${this.tableName}.id`,
          to: `${EmbroideryComplaintObjectionOrmEntity.tableName}.projectId`,
        },
      },
    };
  }
  static get modifiers() {
    return {
      notDeleted(query) {
        query.whereNull(`embroideryProjects.deletedAt`);
      },
      trashed(query) {
        query.whereNotNull(`embroideryProjects.deletedAt`);
      },
      expiredTrash(query, cutoff: string) {
        query.where(`embroideryProjects.deletedAt`, '<=', cutoff);
      },
    };
  }
}
