import {
  checkFirstName,
  checkUsername,
  fallbackUsername,
  validUsername,
} from '../profile-names';
import { EntityBase } from '@libs/base-classes';
import { HashVO, IdVO, S3VO } from '@libs/value-objects';
import { Role } from '@modules/users/types';
import { UserHasEmptyFieldsError } from '@modules/users/domain/errors';

export interface UserEntityProps {
  firstName: string;
  username: string;
  avatarKey?: S3VO;
  tgId?: string;
  totalStitches: number;
  role: Role;
  refreshTokenHash?: HashVO;
  email?: string;
  emailVerifiedAt?: string;
  passwordHash?: string;
}

type CreateUserEntityProps = Pick<
  UserEntityProps,
  'tgId' | 'refreshTokenHash' | 'email' | 'passwordHash'
> & {
  role?: Role;
  username?: string;
  firstName?: string;
};

type UpdateUserEntityProps = Partial<
  Pick<UserEntityProps, 'firstName' | 'username'>
>;

export class UserEntity extends EntityBase<UserEntityProps> {
  protected readonly _id: IdVO;

  public static create(props: CreateUserEntityProps): UserEntity {
    return new UserEntity({
      props: {
        ...props,
        role: props.role ?? Role.user,
        totalStitches: 0,
        firstName: checkFirstName(props.firstName ?? 'Пользователь'),
        username: validUsername(props.username)
          ? checkUsername(props.username)
          : fallbackUsername(),
      },
    });
  }

  public addStitches(value: number) {
    this.props.totalStitches += value;
  }

  public assignReviewer() {
    this.props.role = Role.reviewer;
  }

  public removeReviewerRole() {
    this.props.role = Role.user;
  }

  public update(props: UpdateUserEntityProps) {
    const firstName =
      props.firstName === undefined
        ? this.props.firstName
        : checkFirstName(props.firstName);
    const username =
      props.username === undefined
        ? this.props.username
        : checkUsername(props.username);
    this.props.firstName = firstName;
    this.props.username = username;
  }

  public setRefreshTokenHash(refreshTokenHash: HashVO) {
    this.props.refreshTokenHash = refreshTokenHash;
  }

  protected validate() {
    const { role, totalStitches, username, firstName } = this.props;

    const requiredFields = [role, totalStitches, username, firstName];

    if (requiredFields.some((f) => f === null || f === undefined)) {
      throw new UserHasEmptyFieldsError();
    }
    this.props.firstName = checkFirstName(firstName);
    this.props.username = checkUsername(username);
  }
}
