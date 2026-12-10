import { pipeline } from 'node:stream/promises';
import { DshError, sha256Hex } from '@dsh-commons/protocol';
import {
  communityAttachmentKindSchema,
  communityCommandSchema,
  communityIdSchema as uuid,
  communityNameSchema,
  communityPackageBootstrapSchema,
  communitySecretSchema,
  communitySlugSchema,
  isCommunityText,
} from '@dsh-commons/protocol/community';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AdminTokenGuard } from '../common/admin-token.guard.js';
import { ADMIN_TOKEN_HEADER } from '../common/tokens.js';
import { CommunityAuth } from './auth.js';
import { PART_BYTES, CommunityMedia } from './media.js';
import { CommunityOperations } from './operations.js';
import { CommunityRead } from './read.js';
import { CommunityDirectory } from './spaces.js';
import { bearer, parse } from './store.js';

const page = {
  cursor: z.string().max(90).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
};
const pageSchema = z.strictObject(page);
const token = (req: Request) => bearer(req.get('authorization'));
function operatorToken(req: Request) {
  const parsed = communitySecretSchema.safeParse(req.get('x-dsh-operator-token'));
  return parsed.success ? parsed.data : undefined;
}
export const operator = (req: Request) => {
  const raw = operatorToken(req);
  return raw && sha256Hex(raw);
};
const communityOperator = (req: Request) => ({
  operatorDigest: operator(req),
  rootCredential: req.get(ADMIN_TOKEN_HEADER),
});
const startDevice = z.strictObject({
  mode: z.enum(['create', 'existing', 'operate', 'add-passkey', 'recover']),
  label: communityNameSchema,
});
const userCode = z.string().regex(/^[2-9A-HJ-NP-Z]{8}$/i);
const authOptions = z.strictObject({
  code: userCode,
  displayName: communityNameSchema.optional(),
  recoveryCode: communitySecretSchema.optional(),
});
const authProof = z.strictObject({
  code: userCode,
  challenge: z.string().min(1).max(256),
  response: z.unknown(),
});
const mediaStart = z.strictObject({
  uploadId: uuid,
  name: z.string().trim().min(1).max(200).refine(isCommunityText),
  kind: communityAttachmentKindSchema,
  size: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
});

@Controller('v1/community')
export class CommunityController {
  constructor(
    private readonly auth: CommunityAuth,
    private readonly directory: CommunityDirectory,
    private readonly operations: CommunityOperations,
    private readonly read: CommunityRead,
    private readonly media: CommunityMedia,
  ) {}

  @Post('admin/packages/bootstrap')
  @HttpCode(200)
  @UseGuards(AdminTokenGuard)
  async bootstrapPackage(@Body() body: unknown) {
    const { key, title, ownerAccountId } = parse(communityPackageBootstrapSchema, body);
    const packageId = await this.directory.bootstrap(key, title, ownerAccountId);
    return { packageId };
  }

  @Get('directory')
  directoryPage(@Query('after') after: unknown) {
    return this.directory.directory(parse(communitySlugSchema.optional(), after));
  }

  @Get('communities/:id/invites')
  invites(@Param('id') id: string, @Query('after') after: unknown, @Req() req: Request) {
    return this.directory.invites(
      parse(uuid, id),
      token(req),
      communityOperator(req),
      parse(uuid.optional(), after),
    );
  }

  @Post('auth/device')
  @HttpCode(200)
  async device(@Body() body: unknown, @Req() req: Request) {
    await this.auth.limit(`start:${req.ip}`, 120, 600);
    const input = parse(startDevice, body);
    return this.auth.start(input.mode, input.label, token(req), operatorToken(req));
  }

  @Post('auth/options')
  @HttpCode(200)
  async options(@Body() body: unknown, @Req() req: Request) {
    await this.auth.limit(`options-ip:${req.ip}`, 240, 600);
    const input = parse(authOptions, body);
    return this.auth.options(input.code, input.displayName, input.recoveryCode);
  }

  @Post('auth/approve')
  @HttpCode(200)
  async approve(@Body() body: unknown, @Req() req: Request) {
    await this.auth.limit(`approve-ip:${req.ip}`, 240, 600);
    const input = parse(authProof, body);
    return this.auth.verify(input.code, input.challenge, input.response);
  }

  @Post('auth/deny')
  @HttpCode(200)
  async deny(@Body() body: unknown, @Req() req: Request) {
    await this.auth.limit(`deny-ip:${req.ip}`, 240, 600);
    return this.auth.deny(parse(z.strictObject({ code: userCode }), body).code);
  }

  @Post('auth/token')
  @HttpCode(200)
  async redeem(@Body() body: unknown, @Req() req: Request) {
    await this.auth.limit(`token-ip:${req.ip}`, 1_000, 60);
    return this.auth.redeem(
      parse(z.strictObject({ deviceCode: communitySecretSchema }), body).deviceCode,
    );
  }

  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(@Body() body: unknown, @Req() req: Request) {
    await this.auth.limit(`refresh-ip:${req.ip}`, 300, 60);
    return this.auth.refresh(
      parse(z.strictObject({ refreshToken: communitySecretSchema }), body).refreshToken,
    );
  }

  @Get('auth/sessions')
  sessions(@Req() req: Request) {
    return this.auth.sessions(token(req));
  }

  @Delete('auth/sessions/:id')
  revoke(@Param('id') id: string, @Req() req: Request) {
    return this.auth.revoke(parse(uuid, id), token(req));
  }

  @Post('auth/recovery-codes')
  @HttpCode(200)
  recoveryCodes(@Req() req: Request) {
    return this.auth.recoveryCodes(token(req), operatorToken(req));
  }

  @Get('auth/credentials')
  credentials(@Req() req: Request) {
    return this.auth.credentials(token(req));
  }

  @Delete('auth/credentials/:id')
  removeCredential(@Param('id') id: string, @Req() req: Request) {
    return this.auth.removeCredential(
      parse(z.string().min(1).max(2048), id),
      token(req),
      operatorToken(req),
    );
  }

  @Get('me')
  me(@Req() req: Request) {
    return this.read.snapshot(token(req), communityOperator(req));
  }

  @Get('me/members')
  memberDirectory(@Query() query: unknown, @Req() req: Request) {
    const { q, ...options } = parse(
      z.strictObject({ ...page, q: communityNameSchema.optional() }),
      query,
    );
    return this.read.memberDirectory(options, q, token(req));
  }

  @Get('me/members/:id')
  memberProfile(@Param('id') id: string, @Query() query: unknown, @Req() req: Request) {
    return this.read.memberProfile(parse(uuid, id), parse(pageSchema, query), token(req));
  }

  @Patch('me/profile')
  profile(@Body() body: unknown, @Req() req: Request) {
    return this.read.profile(
      token(req),
      parse(z.strictObject({ displayName: communityNameSchema }), body).displayName,
    );
  }

  @Put('me/profile/avatar')
  @HttpCode(200)
  profileAvatar(@Body() body: unknown, @Req() req: Request) {
    const { image } = parse(z.strictObject({ image: z.string().max(98_304).nullable() }), body);
    return this.read.profileAvatar(token(req), image);
  }

  @Get('profiles/:id/avatar')
  async avatar(@Param('id') id: string, @Res() res: Response) {
    const image = await this.read.avatar(parse(uuid, id));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type('image/png').send(image);
  }

  @Get('packages')
  packages(@Query() query: unknown, @Req() req: Request) {
    return this.read.packages(parse(pageSchema, query), token(req));
  }

  @Get('communities')
  spaces(@Query() query: unknown, @Req() req: Request) {
    return this.read.spaces(parse(pageSchema, query), token(req), communityOperator(req));
  }

  @Get('rooms')
  rooms(@Query() query: unknown, @Req() req: Request) {
    return this.read.rooms(parse(pageSchema, query), token(req), operator(req));
  }

  @Get('rooms/:id')
  room(@Param('id') id: string, @Req() req: Request) {
    return this.read.room(parse(uuid, id), token(req), operator(req));
  }

  @Get('rooms/:id/messages')
  messages(@Param('id') id: string, @Query() query: unknown, @Req() req: Request) {
    const { q, ...options } = parse(
      z.strictObject({ ...page, q: communityNameSchema.optional(), anchor: uuid.optional() }),
      query,
    );
    return this.read.messages(parse(uuid, id), options, q, token(req));
  }

  @Get('rooms/:id/members')
  roomMembers(@Param('id') id: string, @Query() query: unknown, @Req() req: Request) {
    return this.read.members({ roomId: parse(uuid, id) }, parse(pageSchema, query), token(req));
  }

  @Post('rooms/:id/messages/selection')
  @HttpCode(200)
  selectedMessages(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const input = parse(z.strictObject({ ids: z.array(uuid).min(1).max(20) }), body);
    return this.read.selectedMessages(parse(uuid, id), input.ids, token(req));
  }

  @Get('communities/:id/members')
  spaceMembers(@Param('id') id: string, @Query() query: unknown, @Req() req: Request) {
    return this.read.members({ spaceId: parse(uuid, id) }, parse(pageSchema, query), token(req));
  }

  @Get('packages/:id/audit')
  packageAudit(@Param('id') id: string, @Query() query: unknown, @Req() req: Request) {
    return this.read.audit(
      { packageId: parse(uuid, id) },
      parse(pageSchema, query),
      token(req),
      operator(req),
    );
  }

  @Get('rooms/:id/audit')
  roomAudit(@Param('id') id: string, @Query() query: unknown, @Req() req: Request) {
    return this.read.audit(
      { roomId: parse(uuid, id) },
      parse(pageSchema, query),
      token(req),
      operator(req),
    );
  }

  @Post('commands')
  async command(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.operations.submit(
      parse(communityCommandSchema, body),
      parse(uuid, req.get('idempotency-key')),
      token(req),
      communityOperator(req),
    );
    res.status('state' in result ? 202 : 200);
    return result;
  }

  @Get('operations/:id')
  async operation(
    @Param('id') id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.operations.find(parse(uuid, id), token(req), communityOperator(req));
    res.status('state' in result ? 202 : 200);
    return result;
  }

  @Post('rooms/:id/media')
  @HttpCode(200)
  startUpload(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.media.start(parse(uuid, id), parse(mediaStart, body), token(req), operator(req));
  }

  @Put('rooms/:id/media/:mediaId/parts/:part')
  async uploadPart(@Param() params: unknown, @Req() req: Request) {
    const { id, mediaId, part } = parse(
      z.object({
        id: uuid,
        mediaId: uuid,
        part: z
          .string()
          .regex(/^\d{1,3}$/)
          .transform(Number),
      }),
      params,
    );
    const access = token(req);
    if (!access)
      throw new DshError('IM_COMMUNITY_SIGN_IN_REQUIRED', 'a valid site session is required');
    if (!req.is('application/octet-stream') || req.get('content-encoding')) {
      throw new DshError(
        'IM_MEDIA_TYPE_UNSUPPORTED',
        'upload parts require application/octet-stream',
      );
    }
    return this.media.part(id, mediaId, part, await readPart(req), access, operator(req));
  }

  @Post('rooms/:id/media/:mediaId/finish')
  @HttpCode(200)
  finishUpload(@Param('id') id: string, @Param('mediaId') mediaId: string, @Req() req: Request) {
    return this.media.finish(parse(uuid, id), parse(uuid, mediaId), token(req), operator(req));
  }

  @Get('rooms/:id/media/:mediaId')
  async download(
    @Param('id') id: string,
    @Param('mediaId') mediaId: string,
    @Query('download') download: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const range = req.get('range');
    try {
      const media = await this.media.download(
        parse(uuid, id),
        parse(uuid, mediaId),
        range,
        token(req),
      );
      const disposition = media.kind === 'file' || download === '1' ? 'attachment' : 'inline';
      const name = encodeURIComponent(media.filename).replace(
        /[!'()*]/g,
        (char) => `%${char.charCodeAt(0).toString(16)}`,
      );
      res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${name}`);
      res.setHeader('Content-Type', media.contentType);
      res.setHeader('Content-Length', media.length);
      res.setHeader('Accept-Ranges', 'bytes');
      if (media.range) {
        res.setHeader('Content-Range', media.range);
        res.status(206);
      }
      await pipeline(media.stream, res);
    } catch (error) {
      if (error instanceof DshError && error.code === 'IM_MEDIA_RANGE_INVALID') {
        const details = error.details as { size: number };
        res.setHeader('Content-Range', `bytes */${details.size}`);
      }
      if (!res.destroyed) throw error;
    }
  }
}

async function readPart(req: Request) {
  const tooLarge = () => new DshError('IM_MEDIA_TOO_LARGE', 'part exceeds the allowed length');
  if (Number(req.get('content-length')) > PART_BYTES) throw tooLarge();
  const parts: Buffer[] = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const data = Buffer.from(chunk as Uint8Array);
    length += data.length;
    if (length > PART_BYTES) throw tooLarge();
    parts.push(data);
  }
  return Buffer.concat(parts, length);
}
