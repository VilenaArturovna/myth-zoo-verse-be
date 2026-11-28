import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { EmbroideryTables } from '@libs/tables';
import { EmbroideryProjectStatus } from '@modules/embroidery/types';
import {
  uuid,
  date,
  nullable,
  enumeration,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { EmbroideryProjectObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-project.objection.orm-entity';

export interface EmbroideryStatusEventOrmEntityProps {
  projectId: string;
  previousStatus?: EmbroideryProjectStatus | null;
  newStatus: EmbroideryProjectStatus;
  effectiveDate: string | null;
  sequence: number;
}

export class EmbroideryStatusEventObjectionOrmEntity
  extends ModelBase
  implements EmbroideryStatusEventOrmEntityProps
{
  static tableName = EmbroideryTables.statusEvents;
  static idColumn = 'id';
  projectId: string;
  previousStatus?: EmbroideryProjectStatus | null;
  newStatus: EmbroideryProjectStatus;
  effectiveDate: string | null;
  sequence: number;
  project?: EmbroideryProjectObjectionOrmEntity;
  static create(props: EmbroideryStatusEventOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: ['projectId', 'newStatus', 'effectiveDate', 'sequence'],
      properties: {
        ...baseProperties,
        projectId: uuid,
        previousStatus: nullable(enumeration(EmbroideryProjectStatus)),
        newStatus: enumeration(EmbroideryProjectStatus),
        effectiveDate: nullable(date),
        sequence: { type: 'integer', minimum: 0, maximum: 2147483647 },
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
