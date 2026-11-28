import { StorageModule } from '@modules/storage/storage.module';
import { UserAvatarService } from './avatars/user-avatar.service';
import { UserProfileRepository } from './profile/user-profile.repository';
import { UpdateOwnProfileHandler } from './profile/update-profile.command';
import { OwnProfileController } from './profile/own-profile.controller';
import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { UsersUnitOfWork } from '@modules/users/database/unit-of-work';
import { queryControllers, queryHandlers } from '@modules/users/queries';
import { readDaoProviders } from '@modules/users/database';
import { GetUserReadDao } from '@modules/users/database/read-model';

@Module({
  imports: [CqrsModule, StorageModule],
  exports: [GetUserReadDao, UsersUnitOfWork, UserAvatarService],
  providers: [
    UserAvatarService,
    UserProfileRepository,
    UpdateOwnProfileHandler,
    UsersUnitOfWork,
    ...readDaoProviders,
    ...queryHandlers,
  ],
  controllers: [OwnProfileController, ...queryControllers],
})
export class UsersModule {}
