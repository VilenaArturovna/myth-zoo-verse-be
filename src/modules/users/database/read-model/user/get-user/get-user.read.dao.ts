import { ReadDaoBase, ExceptionBase } from '@libs/base-classes';
import { Result } from '@libs/utils';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { GetUserQuery } from '@modules/users/queries';
import { Role } from '@modules/users/types';

export class GetUserDaoModel {
  @ApiProperty()
  id: string;

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;

  @ApiProperty()
  firstName: string;

  @ApiProperty()
  username: string;

  @ApiPropertyOptional({ nullable: true })
  avatarUrl: string | null;

  @ApiProperty()
  totalStitches: number;

  @ApiProperty()
  role: Role;
}

export abstract class GetUserReadDao extends ReadDaoBase<
  GetUserDaoModel,
  GetUserQuery
> {
  abstract query(
    query: GetUserQuery,
  ): Promise<Result<GetUserDaoModel, ExceptionBase>>;
}
