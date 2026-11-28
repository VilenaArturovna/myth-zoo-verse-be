import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MyId } from '@src/common';
import {
  CreateEmbroideryEntryDto,
  PatchEmbroideryEntryDto,
  EntryListDto,
  EntryTimeZoneDto,
} from './entry.dto';
import {
  CreateEmbroideryEntryCommand,
  PatchEmbroideryEntryCommand,
  DeleteEmbroideryEntryCommand,
  GetEmbroideryEntriesQuery,
  GetEmbroideryEntryQuery,
} from './entry.cqrs';

@ApiTags('embroidery/entries')
@ApiBearerAuth()
@Controller('embroidery/projects/:id/entries')
export class EmbroideryEntryController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}
  @Post()
  async create(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) projectId: string,
    @Body() input: CreateEmbroideryEntryDto,
  ) {
    return (
      await this.commands.execute(
        new CreateEmbroideryEntryCommand(userId, projectId, input),
      )
    ).unwrap();
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  async list(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) projectId: string,
    @Query() input: EntryListDto,
  ) {
    return (
      await this.queries.execute(
        new GetEmbroideryEntriesQuery(userId, projectId, input),
      )
    ).unwrap();
  }
  @Get(':entryId')
  @Header('Cache-Control', 'no-store')
  async one(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) projectId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
  ) {
    return (
      await this.queries.execute(
        new GetEmbroideryEntryQuery(userId, projectId, entryId),
      )
    ).unwrap();
  }
  @Patch(':entryId')
  async update(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) projectId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() input: PatchEmbroideryEntryDto,
  ) {
    return (
      await this.commands.execute(
        new PatchEmbroideryEntryCommand(userId, projectId, entryId, input),
      )
    ).unwrap();
  }
  @Delete(':entryId')
  @HttpCode(204)
  async remove(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) projectId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Query() input: EntryTimeZoneDto,
  ) {
    (
      await this.commands.execute(
        new DeleteEmbroideryEntryCommand(userId, projectId, entryId, input),
      )
    ).unwrap();
  }
}
