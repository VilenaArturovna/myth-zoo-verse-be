import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { EmbroideryTables } from '@libs/tables';
import {
  uuid,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { UserObjectionOrmEntity } from '@modules/users/database/entities/user/user.objection.orm-entity';
import { EmbroideryProjectObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-project.objection.orm-entity';

export interface EmbroideryLikeOrmEntityProps {
  userId: string;
  projectId: string;
}

export class EmbroideryLikeObjectionOrmEntity
  extends ModelBase
  implements EmbroideryLikeOrmEntityProps
{
  static tableName = EmbroideryTables.likes;
  static idColumn = ['userId', 'projectId'];
  userId: string;
  projectId: string;
  user?: UserObjectionOrmEntity;
  project?: EmbroideryProjectObjectionOrmEntity;
  static create(props: EmbroideryLikeOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: ['userId', 'projectId'],
      properties: { ...baseProperties, userId: uuid, projectId: uuid },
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
