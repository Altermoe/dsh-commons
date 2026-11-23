import { sha256Hex } from '@dsh-commons/protocol';
import { communitySecretSchema, communitySlugSchema } from '@dsh-commons/protocol/community';
import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { DbService } from '../db/db.service.js';
import { cardPage, verifyPage, verifyScript } from './browser.js';
import { CommunityMatrix, matrixBatchSchema } from './matrix.js';
import { CommunityMedia } from './media.js';
import { CommunityDirectory } from './spaces.js';
import { bearer, parse } from './store.js';

@Controller()
export class CommunityEdgeController {
  private probes?: { until: number; result: ReturnType<CommunityEdgeController['probe']> };

  constructor(
    private readonly db: DbService,
    private readonly directory: CommunityDirectory,
    private readonly matrix: CommunityMatrix,
    private readonly media: CommunityMedia,
  ) {}

  @Get('v1/community/ready')
  async ready(@Res({ passthrough: true }) res: Response) {
    if (!this.probes || this.probes.until <= Date.now()) {
      this.probes = { until: Date.now() + 10_000, result: this.probe() };
    }
    const result = await this.probes.result;
    if (result.status !== 'ready') res.status(503);
    return result;
  }

  private async probe() {
    const [db, matrix, s3] = await Promise.allSettled([
      this.db.ping(),
      this.matrix.rooms.probe(),
      this.media.probe(),
    ]);
    return {
      status: [db, matrix, s3].every((result) => result.status === 'fulfilled')
        ? 'ready'
        : 'not_ready',
      database: db.status === 'fulfilled' ? 'ok' : 'unavailable',
      matrix: matrix.status === 'fulfilled' ? 'ok' : 'unavailable',
      media: this.media.enabled ? (s3.status === 'fulfilled' ? 'ok' : 'unavailable') : 'disabled',
    };
  }

  @Get('community/verify')
  verifyPage(@Res() res: Response) {
    res.type('html').send(verifyPage);
  }

  @Get('community/verify.js')
  verifyScript(@Res() res: Response) {
    res.type('js').send(verifyScript);
  }

  @Get('c/:slug')
  async card(@Param('slug') slug: string, @Req() req: Request, @Res() res: Response) {
    this.render(
      req,
      res,
      await this.directory.card(parse(communitySlugSchema, slug), bearer(req.get('authorization'))),
    );
  }

  @Get('invite/:token')
  async invite(@Param('token') token: string, @Req() req: Request, @Res() res: Response) {
    const digest = sha256Hex(parse(communitySecretSchema, token));
    this.render(req, res, await this.directory.invite(digest, bearer(req.get('authorization'))));
  }

  private render(
    req: Request,
    res: Response,
    entry: Awaited<ReturnType<CommunityDirectory['card']>>,
  ) {
    if (req.get('accept')?.includes('text/html'))
      res.type('html').send(cardPage(entry.card.title, entry.card.description));
    else res.json(entry);
  }

  @Post('_matrix/app/v1/ping')
  @HttpCode(200)
  ping(@Req() req: Request) {
    this.matrix.verifyToken(this.matrixToken(req));
    return {};
  }

  @Put('_matrix/app/v1/transactions/:id')
  transactions(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    this.matrix.verifyToken(this.matrixToken(req));
    return this.matrix.receive(
      parse(z.string().min(1).max(128), id),
      parse(matrixBatchSchema, body),
    );
  }

  private matrixToken(req: Request) {
    const auth = req.get('authorization');
    return auth === undefined
      ? typeof req.query['access_token'] === 'string'
        ? req.query['access_token']
        : undefined
      : /^Bearer (\S{1,1024})$/i.exec(auth)?.[1];
  }
}
