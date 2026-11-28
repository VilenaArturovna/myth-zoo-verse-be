import { CoreTables } from '@libs/tables';
import { UserModel, UserOrmEntityProps } from './user.orm-entity';

export class UserObjectionOrmEntity extends UserModel {
  static tableName = CoreTables.users;

  static create(props: UserOrmEntityProps) {
    return this.fromJson(props);
  }

  static get jsonSchema() {
    return {
      type: 'object',
      required: ['firstName', 'username', 'totalStitches', 'role'],
      properties: {
        id: { type: 'string' },
        createdAt: { type: 'string' },
        updatedAt: { type: 'string' },
        firstName: { type: 'string', minLength: 1, maxLength: 50 },
        username: { type: 'string', minLength: 3, maxLength: 30 },
        tgId: { type: ['string', 'null'] },
        email: { type: ['string', 'null'] },
        emailVerifiedAt: { type: ['string', 'null'] },
        passwordHash: { type: ['string', 'null'] },
        totalStitches: { type: 'number' },
        role: { type: 'string' },
        avatarKey: { type: ['string', 'null'] },
        refreshTokenHash: { type: ['string', 'null'] },
      },
    };
  }
}
