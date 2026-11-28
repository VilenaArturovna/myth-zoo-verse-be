import { CommandHandler } from '@nestjs/cqrs';
import { Result } from '@libs/utils';
import { UpdateProfileDto } from './update-profile.dto';
import { UserProfileRepository } from './user-profile.repository';
export class UpdateOwnProfileCommand {
  constructor(
    readonly userId: string,
    readonly changes: UpdateProfileDto,
  ) {}
}
@CommandHandler(UpdateOwnProfileCommand)
export class UpdateOwnProfileHandler {
  constructor(private readonly repository: UserProfileRepository) {}
  async execute(command: UpdateOwnProfileCommand) {
    try {
      return Result.ok(
        await this.repository.updateOwn(command.userId, command.changes),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}
