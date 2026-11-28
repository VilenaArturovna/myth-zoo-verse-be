import { ModelBase, OrmEntityBase } from '@libs/base-classes';
import { Role } from '@modules/users/types';

export interface UserOrmEntityProps {
  tgId?: string;
  email?: string;
  emailVerifiedAt?: string;
  passwordHash?: string;
  firstName: string;
  username: string;
  avatarKey?: string;
  totalStitches: number;
  role: Role;
  refreshTokenHash?: string;
}

export class UserOrmEntity
  extends OrmEntityBase<UserOrmEntityProps>
  implements UserOrmEntityProps
{
  avatarKey?: string;
  role: Role;
  tgId?: string;
  email?: string;
  emailVerifiedAt?: string;
  passwordHash?: string;
  totalStitches: number;
  firstName: string;
  username: string;
  refreshTokenHash?: string;
}

export class UserModel extends ModelBase implements UserOrmEntity {
  avatarKey?: string;
  role: Role;
  tgId?: string;
  email?: string;
  emailVerifiedAt?: string;
  passwordHash?: string;
  totalStitches: number;
  firstName: string;
  username: string;
  refreshTokenHash?: string;
}
