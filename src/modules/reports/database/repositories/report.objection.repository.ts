import {
  PHOTO_FIELDS,
  THUMBNAIL_FIELDS,
  ALL_PHOTO_FIELDS,
  isReportObjectKey,
  thumbnailKeyFor,
  ReportPhotoType,
  isReportPhotoKey,
} from '../../photos/report-photo.type';
import { ReportStitchGrantEntity } from '../../domain/entities/report-stitch-grant.entity';
import { StitchGrantsObjectionRepository } from './stitch-grants.objection.repository';
import { Role } from '@modules/users/types';
import { DateVO } from '@libs/value-objects';
import {
  ReportReviewAction,
  ReportReviewDecision,
} from '@modules/reports/types/report-review-action.type';
import { ReportReviewHistoryEntity } from '../../domain/entities/report-review-history.entity';
import { ReviewHistoryObjectionRepository } from './review-history.objection.repository';
import { ReviewSkipsObjectionRepository } from './review-skips.objection.repository';
import { CoreTables } from '@libs/tables';
import { ReportStatus } from '@modules/reports/types';
import { ExceptionBase, ObjectionRepositoryBase } from '@libs/base-classes';
import { TrxId, UnitOfWork } from '@libs/unit-of-work';
import { ReportEntity, ReportEntityProps } from '@modules/reports/domain';
import { ReportObjectionOrmEntity, ReportOrmEntity } from '../entities';
import { ReportOrmMapper } from '../mappers';
import { IdVO, UuidVO } from '@libs/value-objects';
import { Result } from '@libs/utils';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@libs/exceptions';

export class ReportObjectionRepository extends ObjectionRepositoryBase<
  ReportEntity,
  ReportEntityProps,
  ReportOrmEntity,
  ReportObjectionOrmEntity,
  ReportOrmMapper
> {
  constructor(
    protected readonly unitOfWork: UnitOfWork,
    protected readonly trxId: TrxId,
  ) {
    super(ReportObjectionOrmEntity, new ReportOrmMapper(), unitOfWork, trxId);
    this.grants = new StitchGrantsObjectionRepository(unitOfWork, trxId);
    this.history = new ReviewHistoryObjectionRepository(unitOfWork, trxId);
    this.skips = new ReviewSkipsObjectionRepository(unitOfWork, trxId);
    this.graph = {
      codeWord: true,
    };
  }

  private readonly graph: object;
  protected readonly grants: StitchGrantsObjectionRepository;
  protected readonly history: ReviewHistoryObjectionRepository;
  protected readonly skips: ReviewSkipsObjectionRepository;

  private async lockReviewer(reviewerId: string) {
    const trx = this.unitOfWork.getTrx(this.trxId);
    await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [
      `reports:reviewer:${reviewerId}`,
    ]);
    const actor = await trx(CoreTables.users)
      .where('id', reviewerId)
      .forShare()
      .first('role');
    if (!actor || ![Role.reviewer, Role.admin].includes(actor.role))
      throw new ForbiddenException('Нет прав проверяющего');
  }

  private async now(): Promise<Date> {
    return (
      await this.unitOfWork
        .getTrx(this.trxId)
        .raw('SELECT clock_timestamp() AS now')
    ).rows[0].now;
  }

  private async appendHistory(
    row: { id: string; reviewerId: string; reviewAssignmentId: string },
    action: ReportReviewAction,
    now: Date,
    reviewerComment?: string,
  ) {
    if (!row.reviewerId || !row.reviewAssignmentId)
      throw new ConflictException('У назначения отсутствует идентификатор');
    (
      await this.history.append(
        ReportReviewHistoryEntity.create({
          reportId: new UuidVO(row.id),
          reviewerId: new UuidVO(row.reviewerId),
          reviewAssignmentId: new UuidVO(row.reviewAssignmentId),
          action,
          actedAt: new DateVO(now),
          reviewerComment,
        }),
      )
    ).unwrap();
  }

  private async expireLockedReview(
    row: { id: string; reviewerId: string; reviewAssignmentId: string },
    now: Date,
  ): Promise<boolean> {
    const trx = this.unitOfWork.getTrx(this.trxId);
    const changed = await trx(CoreTables.reports)
      .where({
        id: row.id,
        status: ReportStatus.inReview,
        reviewAssignmentId: row.reviewAssignmentId,
      })
      .where('reviewExpiresAt', '<=', now)
      .update({
        status: ReportStatus.pending,
        reviewerId: null,
        reviewExpiresAt: null,
        reviewAssignmentId: null,
      });
    if (!changed) return false;
    await this.appendHistory(row, ReportReviewAction.expired, now);
    return true;
  }

  async getOrAssignForReview(
    reviewerId: UuidVO,
    requestedId?: UuidVO,
  ): Promise<Result<ReportEntity | null, ExceptionBase>> {
    const trx = this.unitOfWork.getTrx(this.trxId);
    try {
      await this.lockReviewer(reviewerId.value);
      const now = await this.now();
      const current = await trx(CoreTables.reports)
        .where({ reviewerId: reviewerId.value, status: ReportStatus.inReview })
        .where('reviewExpiresAt', '>', now)
        .orderBy('reviewExpiresAt', 'asc')
        .orderBy('id', 'asc')
        .forUpdate()
        .first('id');
      if (current) {
        if (requestedId && requestedId.value !== current.id)
          return Result.fail(
            new ConflictException('У Вас уже есть отчет на проверке'),
          );
        return this.getOneById(new UuidVO(current.id));
      }
      const expired = await trx(CoreTables.reports)
        .where({ reviewerId: reviewerId.value, status: ReportStatus.inReview })
        .where('reviewExpiresAt', '<=', now)
        .forUpdate()
        .select('*');
      for (const row of expired) await this.expireLockedReview(row, now);

      const resetIds: string[] = [];
      for (const row of await this.skips.findCompletedRounds(
        reviewerId.value,
        requestedId?.value,
      )) {
        if (await this.skips.resetIfCompleted(row.id)) resetIds.push(row.id);
      }
      const pending = trx(CoreTables.reports)
        .where({ status: ReportStatus.pending })
        .whereNotExists(
          this.skips.exclusion(reviewerId.value, `${CoreTables.reports}.id`),
        )
        .orderBy('submittedAt', 'asc', 'last')
        .orderBy('id', 'asc')
        .forUpdate()
        .skipLocked();
      if (requestedId) pending.where('id', requestedId.value);
      // A round reset caused by this automatic request only benefits the NEXT request
      // of this reviewer. An explicit manual selection is not an automatic next-report request.
      else if (resetIds.length) pending.whereNotIn('id', resetIds);
      const selected = await pending.first('id');
      if (!selected)
        return requestedId
          ? Result.fail(new ConflictException('Отчет недоступен для проверки'))
          : Result.ok(null);
      await trx(CoreTables.reports)
        .where({ id: selected.id, status: ReportStatus.pending })
        .update({
          status: ReportStatus.inReview,
          reviewerId: reviewerId.value,
          reviewExpiresAt: new Date(+now + 300000),
          reviewAssignmentId: UuidVO.generate().value,
        });
      return this.getOneById(new UuidVO(selected.id));
    } catch (error) {
      return Result.fail(error);
    }
  }

  async completeReview(
    reportId: UuidVO,
    reviewerId: UuidVO,
    assignmentId: UuidVO,
    action: ReportReviewDecision,
    reviewerComment?: string,
  ): Promise<Result<ReportEntity, ExceptionBase>> {
    const trx = this.unitOfWork.getTrx(this.trxId);
    try {
      await this.lockReviewer(reviewerId.value);
      const row = await trx(CoreTables.reports)
        .where('id', reportId.value)
        .forUpdate()
        .first('*');
      if (!row) throw new NotFoundException('Отчет не найден');
      const now = await this.now();
      if (
        row.status !== ReportStatus.inReview ||
        row.reviewerId !== reviewerId.value ||
        row.reviewAssignmentId !== assignmentId.value ||
        !row.reviewExpiresAt ||
        !Number.isFinite(+new Date(row.reviewExpiresAt)) ||
        +new Date(row.reviewExpiresAt) <= +now
      ) {
        throw new ConflictException(
          'Проверка завершена, истекла или назначена другому проверяющему',
        );
      }
      if (action === ReportReviewAction.rejected && !reviewerComment?.trim())
        throw new BadRequestException('Укажите комментарий отклонения');
      // Snapshot the persisted amount/recipient while the report row is locked.
      // Never recalculate normalization or accept client amounts during approval.
      const grant =
        action === ReportReviewAction.approved
          ? ReportStitchGrantEntity.create(
              {
                reportId,
                userId: new UuidVO(row.userId),
                stitchesNormalized: row.stitchesNormalized,
              },
              new DateVO(now),
            )
          : undefined;
      const report = (await this.getOneById(reportId)).unwrap();
      switch (action) {
        case ReportReviewAction.approved:
          report.approve();
          break;
        case ReportReviewAction.rejected:
          report.reject(reviewerComment);
          break;
        case ReportReviewAction.skipped:
          report.skip();
          break;
        default:
          throw new BadRequestException('Неизвестное действие проверки');
      }
      (await this.update(report)).unwrap();
      if (grant) {
        (await this.grants.append(grant)).unwrap();
        const p = grant.getCopiedProps();
        (
          await this.grants.incrementUserTotal(p.userId, p.stitchesNormalized)
        ).unwrap();
      }
      await this.appendHistory(row, action, now, reviewerComment);
      if (action === ReportReviewAction.skipped) {
        await this.skips.record(row.id, reviewerId.value, now);
        await this.skips.resetIfCompleted(row.id);
      } else {
        await this.skips.clear(row.id);
      }
      return Result.ok(report);
    } catch (error) {
      return Result.fail(error);
    }
  }

  async releaseExpiredReviewBatch(
    limit = 50,
  ): Promise<Result<number, ExceptionBase>> {
    const trx = this.unitOfWork.getTrx(this.trxId);
    try {
      const now = await this.now();
      const rows = await trx(CoreTables.reports)
        .where({ status: ReportStatus.inReview })
        .where('reviewExpiresAt', '<=', now)
        .orderBy('reviewExpiresAt', 'asc')
        .orderBy('id', 'asc')
        .limit(limit)
        .forUpdate()
        .skipLocked()
        .select('*');
      let released = 0;
      for (const row of rows)
        if (await this.expireLockedReview(row, now)) released++;
      return Result.ok(released);
    } catch (error) {
      return Result.fail(error);
    }
  }

  async lockDraftCreation(
    userId: UuidVO,
  ): Promise<Result<void, ExceptionBase>> {
    try {
      await this.unitOfWork
        .getTrx(this.trxId)
        .raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [
          `reports:draft:${userId.value}`,
        ]);
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  async hasDraft(userId: UuidVO): Promise<Result<boolean, ExceptionBase>> {
    try {
      const row = await this.unitOfWork
        .getTrx(this.trxId)(CoreTables.reports)
        .where({ userId: userId.value, status: ReportStatus.draft })
        .first('id');
      return Result.ok(!!row);
    } catch (error) {
      return Result.fail(error);
    }
  }

  async saveOwnerContent(
    report: ReportEntity,
    submit = false,
  ): Promise<Result<ReportEntity, ExceptionBase>> {
    try {
      const p = report.getCopiedProps();
      const orm = this.mapper.toOrmEntity(report);
      const patch = {
        userComment: orm.userComment,
        stitchesRaw: orm.stitchesRaw,
        stitchesNormalized: orm.stitchesNormalized,
        ...(submit
          ? { status: ReportStatus.pending, submittedAt: orm.submittedAt }
          : {}),
      };
      const changed = await this.repository
        .query(this.unitOfWork.getTrx(this.trxId))
        .where({ id: report.id.value, userId: p.userId.value })
        .whereIn('status', [ReportStatus.draft, ReportStatus.rejected])
        .patch(patch);
      if (!changed)
        throw new ConflictException(
          'Отчет уже отправлен или недоступен для изменения',
        );
      return Result.ok(report);
    } catch (error) {
      return Result.fail(error);
    }
  }

  async stagePhotoKeys(
    reportId: UuidVO,
    ownerId: UuidVO,
    keys: string[],
  ): Promise<Result<void, ExceptionBase>> {
    try {
      if (
        !keys.length ||
        keys.some((key) => !isReportObjectKey(key, reportId.value))
      )
        throw new BadRequestException('Некорректный ключ фотографии');
      const trx = this.unitOfWork.getTrx(this.trxId);
      const changed = await trx(CoreTables.reports)
        .where({ id: reportId.value, userId: ownerId.value })
        .whereIn('status', [ReportStatus.draft, ReportStatus.rejected])
        .update({
          photoCleanupKeys: trx.raw(
            `"photoCleanupKeys" || jsonb_build_object(${keys.map(() => "?::text, (clock_timestamp() + interval '1 hour')::text").join(', ')})`,
            keys,
          ),
        });
      if (changed !== 1)
        throw new ConflictException('Отчет недоступен для изменения');
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  async forgetUnusedPhotoKey(
    reportId: UuidVO,
    key: string,
  ): Promise<Result<void, ExceptionBase>> {
    try {
      const trx = this.unitOfWork.getTrx(this.trxId);
      const q = trx(CoreTables.reports).where('id', reportId.value);
      for (const field of ALL_PHOTO_FIELDS)
        q.whereRaw('?? IS DISTINCT FROM ?', [field, key]);
      await q.update({
        photoCleanupKeys: trx.raw('"photoCleanupKeys" - ?::text', [key]),
      });
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  async savePhotoKey(
    reportId: IdVO,
    ownerId: UuidVO,
    type: ReportPhotoType,
    key: string,
    thumbnailKey?: string,
  ): Promise<Result<void, ExceptionBase>> {
    try {
      if (
        !Object.values(ReportPhotoType).includes(type) ||
        !isReportPhotoKey(key, reportId.value, type) ||
        (thumbnailKey &&
          (type === ReportPhotoType.screenshot ||
            thumbnailKey !== thumbnailKeyFor(key)))
      )
        throw new BadRequestException('Некорректный ключ фотографии');
      const trx = this.unitOfWork.getTrx(this.trxId);
      const previous = await trx(CoreTables.reports)
        .where({ id: reportId.value, userId: ownerId.value })
        .whereIn('status', [ReportStatus.draft, ReportStatus.rejected])
        .forUpdate()
        .first(...ALL_PHOTO_FIELDS, 'photoCleanupKeys');
      if (!previous)
        throw new ConflictException('Отчет недоступен для изменения');
      const thumbnailField = THUMBNAIL_FIELDS[type];
      const used = [key, ...(thumbnailKey ? [thumbnailKey] : [])];
      const cleanup = { ...previous.photoCleanupKeys };
      for (const current of used) delete cleanup[current];
      const now = await this.now();
      for (const old of [
        previous[PHOTO_FIELDS[type]],
        thumbnailField && previous[thumbnailField],
      ])
        if (
          old &&
          !used.includes(old) &&
          isReportObjectKey(old, reportId.value)
        )
          cleanup[old] = now.toISOString();
      const q = trx(CoreTables.reports)
        .where({ id: reportId.value, userId: ownerId.value })
        .whereIn('status', [ReportStatus.draft, ReportStatus.rejected]);
      // An abandoned upload cannot bind after the cleanup grace period has elapsed.
      for (const current of used)
        q.whereRaw(
          '("photoCleanupKeys"->>?::text)::timestamptz > clock_timestamp()',
          [current],
        );
      const changed = await q.update({
        [PHOTO_FIELDS[type]]: key,
        ...(thumbnailField ? { [thumbnailField]: thumbnailKey ?? null } : {}),
        photoCleanupKeys: JSON.stringify(cleanup),
      });
      if (changed !== 1)
        throw new ConflictException(
          'Отчет уже отправлен или недоступен для изменения',
        );
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  async isPhotoReferenced(
    reportId: UuidVO,
    key: string,
  ): Promise<Result<boolean, ExceptionBase>> {
    try {
      const row = await this.unitOfWork
        .getTrx(this.trxId)(CoreTables.reports)
        .where('id', reportId.value)
        .forUpdate()
        .first(...ALL_PHOTO_FIELDS);
      return Result.ok(!!row && Object.values(row).includes(key));
    } catch (error) {
      return Result.fail(error);
    }
  }

  async photoReadSeconds(
    report: ReportEntity,
    actorId: UuidVO,
    maxSeconds: number,
  ): Promise<Result<number, ExceptionBase>> {
    try {
      const p = report.getCopiedProps();
      if (p.userId.isEqualTo(actorId)) {
        if (p.status !== ReportStatus.approved) return Result.ok(maxSeconds);
        if (!p.approvedAt) return Result.ok(0);
        const now = await this.now();
        return Result.ok(
          Math.max(
            0,
            Math.min(
              maxSeconds,
              Math.floor(
                (+new Date(p.approvedAt.ISOString) +
                  7 * 24 * 60 * 60 * 1000 -
                  +now) /
                  1000,
              ),
            ),
          ),
        );
      }
      if (
        p.status !== ReportStatus.inReview ||
        p.reviewerId?.value !== actorId.value ||
        !p.reviewExpiresAt
      )
        return Result.ok(0);
      const trx = this.unitOfWork.getTrx(this.trxId);
      const actor = await trx(CoreTables.users)
        .where('id', actorId.value)
        .first('role');
      if (!actor || ![Role.reviewer, Role.admin].includes(actor.role))
        return Result.ok(0);
      const now = await this.now();
      return Result.ok(
        Math.max(
          0,
          Math.min(
            maxSeconds,
            Math.floor((+new Date(p.reviewExpiresAt.ISOString) - +now) / 1000),
          ),
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }

  async checkPhotoKeysAvailable(
    report: ReportEntity,
  ): Promise<Result<void, ExceptionBase>> {
    const p = report.getCopiedProps();
    for (const type of Object.values(ReportPhotoType)) {
      const key = p[PHOTO_FIELDS[type]]?.value;
      if (key && !isReportPhotoKey(key, report.id.value, type))
        return Result.fail(
          new BadRequestException(
            'Загрузите фотографии через API загрузки текущего отчета',
          ),
        );
    }
    return Result.ok();
  }

  // Reports are retained, including drafts; there is no manual deletion lifecycle.
  async remove(_id: IdVO): Promise<Result<void, ExceptionBase>> {
    return Result.fail(
      new ForbiddenException('Ручное удаление отчетов запрещено'),
    );
  }

  async getLastByUser(
    userId: UuidVO,
  ): Promise<Result<ReportEntity | null, ExceptionBase>> {
    try {
      const report = await this.repository
        .query(this.unitOfWork.getTrx(this.trxId))
        .findOne({ userId: userId.value })
        .orderBy('createdAt', 'DESC')
        .orderBy('id', 'DESC')
        .withGraphJoined(this.graph);

      if (!report) {
        return Result.ok(null);
      }

      return Result.ok(new ReportOrmMapper().toDomainEntity(report));
    } catch (e) {
      return Result.fail(e);
    }
  }

  async getOneById(id: IdVO): Promise<Result<ReportEntity, ExceptionBase>> {
    const transaction = this.unitOfWork.getTrx(this.trxId);

    try {
      const ormEntity = await this.repository
        .query(transaction)
        .findById(id.value)
        .withGraphFetched(this.graph)
        .forUpdate();

      if (!ormEntity) {
        return Result.fail(new NotFoundException('Entity not found'));
      }

      const domainEntity = this.mapper.toDomainEntity(ormEntity);

      return Result.ok(domainEntity);
    } catch (e) {
      return Result.fail(e);
    }
  }
}
