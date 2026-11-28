import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { EmbroideryTables } from '@libs/tables';
import {
  text,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { EmbroideryDesignerAliasObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-designer-alias.objection.orm-entity';
import { EmbroideryProjectObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-project.objection.orm-entity';
import { EmbroideryWishlistObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-wishlist.objection.orm-entity';

export interface EmbroideryDesignerOrmEntityProps {
  name: string;
}

export class EmbroideryDesignerObjectionOrmEntity
  extends ModelBase
  implements EmbroideryDesignerOrmEntityProps
{
  static tableName = EmbroideryTables.designers;
  static idColumn = 'id';
  name: string;
  aliases?: EmbroideryDesignerAliasObjectionOrmEntity[];
  projects?: EmbroideryProjectObjectionOrmEntity[];
  wishlist?: EmbroideryWishlistObjectionOrmEntity[];
  static create(props: EmbroideryDesignerOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: ['name'],
      properties: { ...baseProperties, name: text },
    };
  }
  static get relationMappings(): RelationMappings {
    return {
      aliases: {
        relation: Model.HasManyRelation,
        modelClass: EmbroideryDesignerAliasObjectionOrmEntity,
        join: {
          from: `${this.tableName}.id`,
          to: `${EmbroideryDesignerAliasObjectionOrmEntity.tableName}.designerId`,
        },
      },
      projects: {
        relation: Model.HasManyRelation,
        modelClass: EmbroideryProjectObjectionOrmEntity,
        join: {
          from: `${this.tableName}.id`,
          to: `${EmbroideryProjectObjectionOrmEntity.tableName}.designerId`,
        },
      },
      wishlist: {
        relation: Model.HasManyRelation,
        modelClass: EmbroideryWishlistObjectionOrmEntity,
        join: {
          from: `${this.tableName}.id`,
          to: `${EmbroideryWishlistObjectionOrmEntity.tableName}.designerId`,
        },
      },
    };
  }
}
