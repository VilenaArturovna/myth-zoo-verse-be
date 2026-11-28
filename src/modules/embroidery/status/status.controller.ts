import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MyId } from '@src/common';
import {
  CompleteProjectDto,
  CorrectStatusEventDto,
  TransitionStatusDto,
} from './status.dto';
import {
  TransitionEmbroideryStatusCommand,
  CompleteEmbroideryProjectCommand,
  CorrectEmbroideryStatusEventCommand,
  GetEmbroideryStatusEventsQuery,
} from './status.cqrs';

@ApiTags('embroidery')
@ApiBearerAuth()
@Controller('embroidery/projects/:id')
export class EmbroideryStatusController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}
  @Post('status')
  async transition(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: TransitionStatusDto,
  ) {
    return (
      await this.commands.execute(
        new TransitionEmbroideryStatusCommand(userId, id, input),
      )
    ).unwrap();
  }
  @Post('complete')
  async complete(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CompleteProjectDto,
  ) {
    return (
      await this.commands.execute(
        new CompleteEmbroideryProjectCommand(userId, id, input),
      )
    ).unwrap();
  }
  @Patch('status-events/:eventId')
  async correct(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() input: CorrectStatusEventDto,
  ) {
    return (
      await this.commands.execute(
        new CorrectEmbroideryStatusEventCommand(userId, id, eventId, input),
      )
    ).unwrap();
  }
  @Get('status-events')
  @Header('Cache-Control', 'no-store')
  async history(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return (
      await this.queries.execute(new GetEmbroideryStatusEventsQuery(userId, id))
    ).unwrap();
  }
}
