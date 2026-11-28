import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { EmbroideryTables } from '@libs/tables';
import {
  uuid,
  text,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { EmbroideryDesignerObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-designer.objection.orm-entity';

export interface EmbroideryDesignerAliasOrmEntityProps {
  designerId: string;
  name: string;
}

export class EmbroideryDesignerAliasObjectionOrmEntity
  extends ModelBase
  implements EmbroideryDesignerAliasOrmEntityProps
{
  static tableName = EmbroideryTables.designerAliases;
  static idColumn = 'id';
  designerId: string;
  name: string;
  designer?: EmbroideryDesignerObjectionOrmEntity;
  static create(props: EmbroideryDesignerAliasOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: ['designerId', 'name'],
      properties: { ...baseProperties, designerId: uuid, name: text },
    };
  }
  static get relationMappings(): RelationMappings {
    return {
      designer: {
        relation: Model.BelongsToOneRelation,
        modelClass: EmbroideryDesignerObjectionOrmEntity,
        join: {
          from: `${this.tableName}.designerId`,
          to: `${EmbroideryDesignerObjectionOrmEntity.tableName}.id`,
        },
      },
    };
  }
}
