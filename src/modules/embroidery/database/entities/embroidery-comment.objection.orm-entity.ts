import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { EmbroideryTables } from '@libs/tables';
import {
  uuid,
  text,
  timestamp,
  nullable,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { EmbroideryProjectObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-project.objection.orm-entity';
import { UserObjectionOrmEntity } from '@modules/users/database/entities/user/user.objection.orm-entity';

export interface EmbroideryCommentOrmEntityProps {
  projectId: string;
  userId: string;
  parentId?: string | null;
  text: string;
  deletedAt?: string | null;
  moderatedAt?: string | null;
  moderatorId?: string | null;
  moderationReason?: string | null;
}

export class EmbroideryCommentObjectionOrmEntity
  extends ModelBase
  implements EmbroideryCommentOrmEntityProps
{
  static tableName = EmbroideryTables.comments;
  static idColumn = 'id';
  projectId: string;
  userId: string;
  parentId?: string | null;
  text: string;
  deletedAt?: string | null;
  moderatedAt?: string | null;
  moderatorId?: string | null;
  moderationReason?: string | null;
  project?: EmbroideryProjectObjectionOrmEntity;
  user?: UserObjectionOrmEntity;
  moderator?: UserObjectionOrmEntity;
  parent?: EmbroideryCommentObjectionOrmEntity;
  replies?: EmbroideryCommentObjectionOrmEntity[];
  static create(props: EmbroideryCommentOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: ['projectId', 'userId', 'text'],
      properties: {
        ...baseProperties,
        projectId: uuid,
        userId: uuid,
        parentId: nullable(uuid),
        text: text,
        deletedAt: nullable(timestamp),
        moderatedAt: nullable(timestamp),
        moderatorId: nullable(uuid),
        moderationReason: nullable(text),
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
      user: {
        relation: Model.BelongsToOneRelation,
        modelClass: UserObjectionOrmEntity,
        join: {
          from: `${this.tableName}.userId`,
          to: `${UserObjectionOrmEntity.tableName}.id`,
        },
      },
      moderator: {
        relation: Model.BelongsToOneRelation,
        modelClass: UserObjectionOrmEntity,
        join: {
          from: `${this.tableName}.moderatorId`,
          to: `${UserObjectionOrmEntity.tableName}.id`,
        },
      },
      parent: {
        relation: Model.BelongsToOneRelation,
        modelClass: EmbroideryCommentObjectionOrmEntity,
        join: {
          from: `${this.tableName}.parentId`,
          to: `${EmbroideryCommentObjectionOrmEntity.tableName}.id`,
        },
      },
      replies: {
        relation: Model.HasManyRelation,
        modelClass: EmbroideryCommentObjectionOrmEntity,
        join: {
          from: `${this.tableName}.id`,
          to: `${EmbroideryCommentObjectionOrmEntity.tableName}.parentId`,
        },
      },
    };
  }
}
