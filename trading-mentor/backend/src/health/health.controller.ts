import { Controller, Get, Module, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { Public } from '../common/decorators';
import { QdrantStore } from '../rag/qdrant.store';

@Controller('health')
export class HealthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly qdrant: QdrantStore,
  ) {}

  @Public()
  @Get()
  async health() {
    const database = await this.db.one('SELECT 1 AS ok').then(() => true, () => false);
    const qdrant = await this.qdrant.ping();
    const body = { status: database && qdrant ? 'ok' : 'degraded', database, qdrant };
    if (body.status !== 'ok') throw new ServiceUnavailableException(body);
    return body;
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
