import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { EmbroideryTables } from '@libs/tables';
import {
  EmbroideryPhotoType,
  EmbroideryPhotoMimeType,
} from '@modules/embroidery/types';
import {
  uuid,
  text,
  nullable,
  timestamp,
  enumeration,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { EmbroideryProjectObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-project.objection.orm-entity';

export interface EmbroideryPhotoOrmEntityProps {
  projectId: string;
  type: EmbroideryPhotoType;
  slot: 0 | 1 | 2 | 3;
  imageKey: string;
  thumbnailKey: string;
  mimeType: EmbroideryPhotoMimeType;
  sizeBytes: number;
  sourceSizeBytes?: number | null;
  thumbnailSizeBytes?: number | null;
  thumbnailWidth?: number | null;
  thumbnailHeight?: number | null;
  width: number;
  height: number;
  uploadedAt?: string;
}

export class EmbroideryPhotoObjectionOrmEntity
  extends ModelBase
  implements EmbroideryPhotoOrmEntityProps
{
  static tableName = EmbroideryTables.photos;
  static idColumn = 'id';
  projectId: string;
  type: EmbroideryPhotoType;
  slot: 0 | 1 | 2 | 3;
  imageKey: string;
  thumbnailKey: string;
  mimeType: EmbroideryPhotoMimeType;
  sizeBytes: number;
  sourceSizeBytes?: number | null;
  thumbnailSizeBytes?: number | null;
  thumbnailWidth?: number | null;
  thumbnailHeight?: number | null;
  width: number;
  height: number;
  uploadedAt?: string;
  project?: EmbroideryProjectObjectionOrmEntity;
  static create(props: EmbroideryPhotoOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: [
        'projectId',
        'type',
        'slot',
        'imageKey',
        'thumbnailKey',
        'mimeType',
        'sizeBytes',
        'width',
        'height',
      ],
      properties: {
        ...baseProperties,
        projectId: uuid,
        type: enumeration(EmbroideryPhotoType),
        slot: { type: 'integer', minimum: 0, maximum: 3 },
        imageKey: text,
        thumbnailKey: text,
        mimeType: {
          type: 'string',
          enum: ['image/jpeg', 'image/png', 'image/webp'],
        },
        sizeBytes: { type: 'integer', minimum: 1, maximum: 2147483647 },
        sourceSizeBytes: nullable({
          type: 'integer',
          minimum: 1,
          maximum: 5242880,
        }),
        thumbnailSizeBytes: nullable({
          type: 'integer',
          minimum: 1,
          maximum: 2147483647,
        }),
        thumbnailWidth: nullable({ type: 'integer', minimum: 1, maximum: 640 }),
        thumbnailHeight: nullable({
          type: 'integer',
          minimum: 1,
          maximum: 640,
        }),
        width: { type: 'integer', minimum: 1, maximum: 2147483647 },
        height: { type: 'integer', minimum: 1, maximum: 2147483647 },
        uploadedAt: timestamp,
      },
    };
  }
  static get relationMappings(): RelationMappings {
    return {
      project: {
        relation: Model.BelongsToOneRelation,
        modelClass: EmbroideryProjectObjectionOrmEntity,
        join: {
          from: `${this.tableName}.projectId`,
          to: `${EmbroideryProjectObjectionOrmEntity.tableName}.id`,
        },
      },
    };
  }
}
