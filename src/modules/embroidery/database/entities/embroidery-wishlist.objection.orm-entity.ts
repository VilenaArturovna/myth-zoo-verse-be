import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { EmbroideryTables } from '@libs/tables';
import {
  uuid,
  text,
  nullable,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { UserObjectionOrmEntity } from '@modules/users/database/entities/user/user.objection.orm-entity';
import { EmbroideryProjectObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-project.objection.orm-entity';
import { EmbroideryDesignerObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-designer.objection.orm-entity';

export interface EmbroideryWishlistOrmEntityProps {
  userId: string;
  sourceProjectId?: string | null;
  designerId?: string | null;
  title: string;
  article?: string | null;
  coverKey?: string | null;
  coverThumbnailKey?: string | null;
}

export class EmbroideryWishlistObjectionOrmEntity
  extends ModelBase
  implements EmbroideryWishlistOrmEntityProps
{
  static tableName = EmbroideryTables.wishlist;
  static idColumn = 'id';
  userId: string;
  sourceProjectId?: string | null;
  designerId?: string | null;
  title: string;
  article?: string | null;
  coverKey?: string | null;
  coverThumbnailKey?: string | null;
  user?: UserObjectionOrmEntity;
  sourceProject?: EmbroideryProjectObjectionOrmEntity;
  designer?: EmbroideryDesignerObjectionOrmEntity;
  static create(props: EmbroideryWishlistOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: ['userId', 'title'],
      properties: {
        ...baseProperties,
        userId: uuid,
        sourceProjectId: nullable(uuid),
        designerId: nullable(uuid),
        title: text,
        article: nullable(text),
        coverKey: nullable(text),
        coverThumbnailKey: nullable(text),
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
      sourceProject: {
        relation: Model.BelongsToOneRelation,
        modelClass: EmbroideryProjectObjectionOrmEntity,
        join: {
          from: `${this.tableName}.sourceProjectId`,
          to: `${EmbroideryProjectObjectionOrmEntity.tableName}.id`,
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
    };
  }
}
