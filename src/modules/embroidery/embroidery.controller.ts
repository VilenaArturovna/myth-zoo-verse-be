import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { MyId, Public } from '@src/common';
import {
  CreateEmbroideryProjectDto,
  PatchEmbroideryProjectDto,
  EmbroideryListDto,
  EmbroideryProjectSummaryDto,
  CreateEmbroideryDesignerDto,
  DesignerListDto,
} from './embroidery.dto';
import {
  CreateEmbroideryProjectCommand,
  PatchEmbroideryProjectCommand,
  CreateEmbroideryDesignerCommand,
  GetOwnEmbroideryProjectsQuery,
  GetOwnEmbroideryProjectsSummaryQuery,
  GetOwnEmbroideryProjectQuery,
  GetEmbroideryCatalogQuery,
  GetPublicEmbroideryProjectQuery,
  GetEmbroideryDesignersQuery,
} from './embroidery.cqrs';

@ApiTags('embroidery')
@Controller('embroidery')
export class EmbroideryController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}
  @ApiBearerAuth()
  @Post('projects')
  async create(
    @MyId() userId: string,
    @Body() input: CreateEmbroideryProjectDto,
  ) {
    return (
      await this.commands.execute(
        new CreateEmbroideryProjectCommand(userId, input),
      )
    ).unwrap();
  }
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @Get('projects/my')
  async my(@MyId() userId: string, @Query() input: EmbroideryListDto) {
    return (
      await this.queries.execute(
        new GetOwnEmbroideryProjectsQuery(userId, input),
      )
    ).unwrap();
  }
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @Get('projects/my/summary')
  @ApiOkResponse({ type: EmbroideryProjectSummaryDto })
  async mySummary(
    @MyId() userId: string,
  ): Promise<EmbroideryProjectSummaryDto> {
    return (
      await this.queries.execute(
        new GetOwnEmbroideryProjectsSummaryQuery(userId),
      )
    ).unwrap();
  }
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @Get('projects/:id')
  async own(@MyId() userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return (
      await this.queries.execute(new GetOwnEmbroideryProjectQuery(userId, id))
    ).unwrap();
  }
  @ApiBearerAuth()
  @Patch('projects/:id')
  async patch(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: PatchEmbroideryProjectDto,
  ) {
    return (
      await this.commands.execute(
        new PatchEmbroideryProjectCommand(userId, id, input),
      )
    ).unwrap();
  }
  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('catalog')
  async catalog(@Query() input: EmbroideryListDto) {
    return (
      await this.queries.execute(new GetEmbroideryCatalogQuery(input))
    ).unwrap();
  }
  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('catalog/:id')
  async publicOne(@Param('id', ParseUUIDPipe) id: string) {
    return (
      await this.queries.execute(new GetPublicEmbroideryProjectQuery(id))
    ).unwrap();
  }
  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('designers')
  async designers(@Query() input: DesignerListDto) {
    return (
      await this.queries.execute(new GetEmbroideryDesignersQuery(input))
    ).unwrap();
  }
  @ApiBearerAuth()
  @Post('designers')
  async createDesigner(@Body() input: CreateEmbroideryDesignerDto) {
    return (
      await this.commands.execute(
        new CreateEmbroideryDesignerCommand(input.name),
      )
    ).unwrap();
  }
}
