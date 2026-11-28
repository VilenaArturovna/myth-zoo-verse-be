import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { PlatformTables } from '@libs/tables';
import {
  uuid,
  text,
  timestamp,
  nullable,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { UserObjectionOrmEntity } from '@modules/users/database/entities/user/user.objection.orm-entity';
import { EmbroideryProjectObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-project.objection.orm-entity';
import { EmbroideryCommentObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-comment.objection.orm-entity';

export interface NotificationOrmEntityProps {
  recipientId: string;
  actorId?: string | null;
  type: string;
  projectId?: string | null;
  commentId?: string | null;
  data?: Record<string, unknown>;
  readAt?: string | null;
}

export class NotificationObjectionOrmEntity
  extends ModelBase
  implements NotificationOrmEntityProps
{
  static tableName = PlatformTables.notifications;
  static idColumn = 'id';
  recipientId: string;
  actorId?: string | null;
  type: string;
  projectId?: string | null;
  commentId?: string | null;
  data?: Record<string, unknown>;
  readAt?: string | null;
  recipient?: UserObjectionOrmEntity;
  actor?: UserObjectionOrmEntity;
  project?: EmbroideryProjectObjectionOrmEntity;
  comment?: EmbroideryCommentObjectionOrmEntity;
  static create(props: NotificationOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: ['recipientId', 'type'],
      properties: {
        ...baseProperties,
        recipientId: uuid,
        actorId: nullable(uuid),
        type: text,
        projectId: nullable(uuid),
        commentId: nullable(uuid),
        data: { type: 'object' },
        readAt: nullable(timestamp),
      },
    };
  }
  static get relationMappings(): RelationMappings {
    return {
      recipient: {
        relation: Model.BelongsToOneRelation,
        modelClass: UserObjectionOrmEntity,
        join: {
          from: `${this.tableName}.recipientId`,
          to: `${UserObjectionOrmEntity.tableName}.id`,
        },
      },
      actor: {
        relation: Model.BelongsToOneRelation,
        modelClass: UserObjectionOrmEntity,
        join: {
          from: `${this.tableName}.actorId`,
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
      comment: {
        relation: Model.BelongsToOneRelation,
        modelClass: EmbroideryCommentObjectionOrmEntity,
        join: {
          from: `${this.tableName}.commentId`,
          to: `${EmbroideryCommentObjectionOrmEntity.tableName}.id`,
        },
      },
    };
  }
}
