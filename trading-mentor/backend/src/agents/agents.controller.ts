import { Body, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { AgentRunner } from './agent-runner';
import { AgentsService } from './agents.service';
import { MorningAgent } from './morning.agent';

@Controller('agents')
export class AgentsController {
  constructor(
    private readonly agents: AgentsService,
    private readonly runner: AgentRunner,
    private readonly morning: MorningAgent,
  ) {}

  @Get()
  list() {
    return this.agents.list();
  }

  @Get('runs')
  runs(@CurrentUser() user: AuthUser) {
    return this.runner.recent(user.id);
  }

  @Get('morning/latest')
  async latest(@CurrentUser() user: AuthUser) {
    const briefing = await this.morning.latest(user.id);
    if (!briefing) throw new NotFoundException('Ranní přehled zatím nebyl vytvořen');
    return briefing;
  }

  @Post(':name/run')
  run(@CurrentUser() user: AuthUser, @Param('name') name: string, @Body() body: Record<string, unknown>) {
    return this.agents.runByName(user.id, name, body ?? {});
  }
}
