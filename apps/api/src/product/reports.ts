import { Body, Controller, Get, Injectable, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import * as s from '../generated/contracts/schemas.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.js';
import { AddressAccessService, uuid } from './addresses.js';
import { fail, limitRate, notFound, operation, page, read, resource, type Input } from './http.js';

@Injectable()
export class ReportsService {
  constructor(private readonly db: PrismaService, private readonly access: AddressAccessService) {}

  async create(addressId: string, reporterId: string | null, body: Input<typeof s.report>) {
    const report = await this.db.report.create({ data: { addressId, reporterId, ...body } });
    return { id: report.id, category: report.category, status: report.status, createdAt: report.createdAt };
  }

  async list(id: string, userId: string, { cursor, limit = 20 }: Input<typeof s.paging>) {
    await this.access.assertCanEdit(id, userId);
    return page(await this.db.report.findMany({
      where: { addressId: id, ...(cursor ? { id: { gt: cursor } } : {}) },
      select: { id: true, category: true, details: true, status: true, createdAt: true },
      orderBy: { id: 'asc' }, take: limit + 1,
    }), limit);
  }

  edit(id: string, userId: string, reportId: string, body: Input<typeof s.reportStatus>) {
    return this.access.withOwner(id, userId, async tx => {
      const where = { id: uuid(reportId), addressId: id };
      if (!(await tx.report.findUnique({ where }))) return notFound();
      const report = await tx.report.update({ where, data: body, select: { id: true, status: true } });
      await tx.auditEvent.create({ data: { addressId: id, actorId: userId, action: 'REPORT_' + body.status } });
      return report;
    });
  }

  moderate(id: string, actorId: string, body: Input<typeof s.addressStatus>) {
    return this.db.$transaction(async tx => {
      const result = await tx.address.updateMany({
        where: { id: uuid(id), status: { not: 'ARCHIVED' } },
        data: { ...body, version: { increment: 1 } },
      });
      if (!result.count) return notFound();
      await tx.auditEvent.create({ data: { addressId: id, actorId, action: 'MODERATION_' + body.status } });
      return { id, status: body.status };
    });
  }
}

@Controller()
export class ReportsController {
  constructor(private readonly auth: AuthService, private readonly access: AddressAccessService, private readonly reports: ReportsService) {}
  private async actor(req: Request) { return (await this.auth.actor(req))!.user; }

  @Post('addresses/:id/reports')
  @operation('Submit a correction or abuse report', 'bearer', s.report, 201)
  async report(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const actor = await this.actor(req);
    limitRate(req, 'report-user', 6, actor.id);
    await this.access.assertCanView(id, actor.id);
    return resource(await this.reports.create(id, actor.id, read(s.report, body)));
  }

  @Post('public/shares/:token/reports')
  @operation('Submit a report with a valid guest link', 'public', s.report, 201)
  async guestReport(@Req() req: Request, @Param('token') token: string, @Body() body: unknown) {
    limitRate(req, 'report-guest', 6);
    const address = await this.access.byToken(token);
    return resource(await this.reports.create(address.id, null, read(s.report, body)));
  }

  @Get('addresses/:id/reports')
  @operation('List reports for an owned address')
  async list(@Req() req: Request, @Param('id') id: string, @Query() query: unknown) {
    return this.reports.list(id, (await this.actor(req)).id, read(s.paging, query));
  }

  @Patch('addresses/:id/reports/:reportId')
  @operation('Change report review status', 'bearer', s.reportStatus)
  async edit(@Req() req: Request, @Param('id') id: string, @Param('reportId') reportId: string, @Body() body: unknown) {
    return resource(await this.reports.edit(id, (await this.actor(req)).id, reportId, read(s.reportStatus, body)));
  }

  @Patch('admin/addresses/:id/status')
  @operation('Moderate address visibility for all audiences', 'bearer', s.addressStatus)
  async moderate(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const actor = await this.actor(req);
    if (actor.role !== 'ADMIN') return fail(403, 'FORBIDDEN', 'Operator access required.');
    return resource(await this.reports.moderate(id, actor.id, read(s.addressStatus, body)));
  }
}
