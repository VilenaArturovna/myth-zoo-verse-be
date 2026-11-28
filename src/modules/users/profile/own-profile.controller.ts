import { AvatarUploadInterceptor } from '../avatars/avatar-upload.interceptor';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { MyId } from '@src/common';
import { routes } from '@libs/routes';
import { UpdateProfileDto } from './update-profile.dto';
import { UpdateOwnProfileCommand } from './update-profile.command';
import { UserAvatarService } from '../avatars/user-avatar.service';
import { ReportImageUpload } from '@modules/reports/photos/report-image';
@ApiTags('users/profile')
@ApiBearerAuth()
@Controller()
export class OwnProfileController {
  constructor(
    private readonly commands: CommandBus,
    private readonly avatars: UserAvatarService,
  ) {}
  @Patch(routes.user.profile.me)
  @ApiOperation({ summary: 'Edit your first name and username' })
  async update(@MyId() userId: string, @Body() input: UpdateProfileDto) {
    // Explicit allowlist; no id, avatar key, role, credentials or counters from the body.
    return (
      await this.commands.execute(
        new UpdateOwnProfileCommand(userId, {
          firstName: input.firstName,
          username: input.username,
        }),
      )
    ).unwrap();
  }
  @Post(routes.user.profile.avatar)
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(AvatarUploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({
    summary: 'Upload or replace your avatar (JPEG, PNG, WebP; max 10 MB)',
  })
  upload(@MyId() userId: string, @UploadedFile() file: ReportImageUpload) {
    return this.avatars.upload(userId, file);
  }
  @Delete(routes.user.profile.avatar)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'Delete your avatar; repeating the request retries physical cleanup',
  })
  remove(@MyId() userId: string) {
    return this.avatars.remove(userId);
  }
  @Get(routes.user.profile.avatar)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Get your temporary avatar URL' })
  avatar(@MyId() userId: string) {
    return this.avatars.ownUrl(userId);
  }
}
