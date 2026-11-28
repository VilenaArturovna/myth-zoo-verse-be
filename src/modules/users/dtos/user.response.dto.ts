import { UserEntity } from '@modules/users/domain';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role } from '@modules/users/types';

export class UserResponseDto {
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
  avatarUrl: string | null = null;

  @ApiProperty()
  totalStitches: number;

  @ApiProperty()
  role: Role;

  constructor(entity: UserEntity) {
    const props = entity.getCopiedProps();
    this.id = entity.id.value;
    this.updatedAt = entity.updatedAt.ISOString;
    this.createdAt = entity.createdAt.ISOString;
    this.firstName = props.firstName;
    this.username = props.username;
    this.totalStitches = props.totalStitches;
    this.role = props.role;
  }
}
