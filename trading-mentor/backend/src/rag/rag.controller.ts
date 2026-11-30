import { BadRequestException, Controller, Get, Global, Module, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { optionalIsoDate } from '../common/dto';
import { EMBEDDER, HashingEmbedder } from './embedder';
import { QdrantStore, RAG_KINDS, RagKind } from './qdrant.store';
import { RagIndexer } from './rag.indexer';
import { RagService } from './rag.service';

@Controller('rag')
export class RagController {
  constructor(
    private readonly rag: RagService,
    private readonly indexer: RagIndexer,
  ) {}

  @Get('search')
  async search(
    @CurrentUser() user: AuthUser,
    @Query('q') q?: string,
    @Query('kinds') kinds?: string,
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    if (!q || q.trim().length === 0 || q.length > 500) throw new BadRequestException('q je povinné (max 500 znaků)');
    const kindList = kinds ? kinds.split(',').map((k) => k.trim()) : undefined;
    if (kindList?.some((k) => !RAG_KINDS.includes(k as RagKind))) throw new BadRequestException(`kinds: ${RAG_KINDS.join(', ')}`);
    const n = limit === undefined ? 5 : Number(limit);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw new BadRequestException('limit musí být 1–20');
    return this.rag.search(user.id, q, {
      kinds: kindList as RagKind[] | undefined,
      limit: n,
      fromDate: optionalIsoDate(from, 'from'),
      toDate: optionalIsoDate(to, 'to'),
    });
  }

  @Get('stats')
  stats(@CurrentUser() user: AuthUser) {
    return this.rag.stats(user.id);
  }

  @Post('reindex')
  reindex(@CurrentUser() user: AuthUser) {
    return this.indexer.reindexUser(user.id);
  }
}

@Global()
@Module({
  controllers: [RagController],
  providers: [{ provide: EMBEDDER, useFactory: () => new HashingEmbedder(256) }, QdrantStore, RagService, RagIndexer],
  exports: [EMBEDDER, QdrantStore, RagService, RagIndexer],
})
export class RagModule {}
