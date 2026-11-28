import {
  CreateEntityProps,
  OrmEntityProps,
  OrmMapper,
} from '@libs/base-classes';
import { UserEntity, UserEntityProps } from '@modules/users/domain';
import { UserOrmEntity, UserOrmEntityProps } from '../entities';
import { HashVO, S3VO } from '@libs/value-objects';

export class UserOrmMapper extends OrmMapper<
  UserEntity,
  UserEntityProps,
  UserOrmEntity
> {
  protected getEntityConstructor(): {
    new (props: CreateEntityProps<UserEntityProps>): UserEntity;
  } {
    return UserEntity;
  }

  protected getOrmEntityConstructor(): {
    new (props: UserOrmEntityProps): UserOrmEntity;
  } {
    return UserOrmEntity;
  }

  protected toDomainProps(ormEntity: UserOrmEntity): UserEntityProps {
    return {
      firstName: ormEntity.firstName,
      username: ormEntity.username,
      totalStitches: ormEntity.totalStitches,
      role: ormEntity.role,
      tgId: ormEntity.tgId,
      email: ormEntity.email,
      emailVerifiedAt: ormEntity.emailVerifiedAt,
      passwordHash: ormEntity.passwordHash,
      avatarKey: ormEntity.avatarKey ? new S3VO(ormEntity.avatarKey) : null,
      refreshTokenHash: ormEntity.refreshTokenHash
        ? new HashVO(ormEntity.refreshTokenHash)
        : null,
    };
  }

  protected toOrmProps(entity: UserEntity): OrmEntityProps<UserOrmEntity> {
    const props = entity.getCopiedProps();
    return {
      role: props.role,
      firstName: props.firstName,
      username: props.username,
      tgId: props.tgId ?? null,
      email: props.email ?? null,
      emailVerifiedAt: props.emailVerifiedAt ?? null,
      passwordHash: props.passwordHash ?? null,
      totalStitches: props.totalStitches,
      avatarKey: props.avatarKey ? props.avatarKey.value : null,
      refreshTokenHash: props.refreshTokenHash
        ? props.refreshTokenHash.value
        : null,
    };
  }
}
