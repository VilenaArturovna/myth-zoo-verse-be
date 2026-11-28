import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { EmbroideryTables } from '@libs/tables';
import { EmbroideryDecimal } from '@modules/embroidery/types';
import {
  uuid,
  integer,
  decimal,
  date,
  nullable,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { EmbroideryProjectObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-project.objection.orm-entity';

export interface EmbroideryEntryOrmEntityProps {
  projectId: string;
  reportDate: string;
  deltaCrosses?: number;
  deltaHalfCrosses?: number;
  deltaPetits?: number;
  deltaBeads?: number;
  deltaBackstitch?: number;
  deltaPercentage?: EmbroideryDecimal;
  minutes?: number | null;
}

export class EmbroideryEntryObjectionOrmEntity
  extends ModelBase
  implements EmbroideryEntryOrmEntityProps
{
  static tableName = EmbroideryTables.entries;
  static idColumn = 'id';
  projectId: string;
  reportDate: string;
  deltaCrosses?: number;
  deltaHalfCrosses?: number;
  deltaPetits?: number;
  deltaBeads?: number;
  deltaBackstitch?: number;
  deltaPercentage?: EmbroideryDecimal;
  minutes?: number | null;
  project?: EmbroideryProjectObjectionOrmEntity;
  static create(props: EmbroideryEntryOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: ['projectId', 'reportDate'],
      properties: {
        ...baseProperties,
        projectId: uuid,
        reportDate: date,
        deltaCrosses: integer,
        deltaHalfCrosses: integer,
        deltaPetits: integer,
        deltaBeads: integer,
        deltaBackstitch: integer,
        deltaPercentage: decimal,
        minutes: nullable(integer),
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
