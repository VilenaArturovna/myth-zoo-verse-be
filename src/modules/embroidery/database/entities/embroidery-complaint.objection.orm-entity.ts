import { ModelBase } from '@libs/base-classes';
import { Model, RelationMappings, JSONSchema } from 'objection';
import { EmbroideryTables } from '@libs/tables';
import { EmbroideryComplaintStatus } from '@modules/embroidery/types';
import {
  uuid,
  text,
  nullable,
  enumeration,
  baseProperties,
} from '@modules/embroidery/database/entities/schema';
import { UserObjectionOrmEntity } from '@modules/users/database/entities/user/user.objection.orm-entity';
import { EmbroideryProjectObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-project.objection.orm-entity';
import { EmbroideryCommentObjectionOrmEntity } from '@modules/embroidery/database/entities/embroidery-comment.objection.orm-entity';

export interface EmbroideryComplaintOrmEntityProps {
  userId: string;
  projectId?: string | null;
  commentId?: string | null;
  reason: string;
  status?: EmbroideryComplaintStatus;
}

export class EmbroideryComplaintObjectionOrmEntity
  extends ModelBase
  implements EmbroideryComplaintOrmEntityProps
{
  static tableName = EmbroideryTables.complaints;
  static idColumn = 'id';
  userId: string;
  projectId?: string | null;
  commentId?: string | null;
  reason: string;
  status?: EmbroideryComplaintStatus;
  user?: UserObjectionOrmEntity;
  project?: EmbroideryProjectObjectionOrmEntity;
  comment?: EmbroideryCommentObjectionOrmEntity;
  static create(props: EmbroideryComplaintOrmEntityProps) {
    return this.fromJson(props);
  }
  static get jsonSchema(): JSONSchema {
    return {
      type: 'object',
      required: ['userId', 'reason'],
      properties: {
        ...baseProperties,
        userId: uuid,
        projectId: nullable(uuid),
        commentId: nullable(uuid),
        reason: text,
        status: enumeration(EmbroideryComplaintStatus),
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
