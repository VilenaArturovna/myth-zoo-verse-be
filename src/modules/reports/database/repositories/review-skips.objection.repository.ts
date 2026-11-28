import { UnitOfWork, TrxId } from '@libs/unit-of-work';
import { CoreTables } from '@libs/tables';
import { Role } from '@modules/users/types';
import { ReportStatus } from '@modules/reports/types';
import { ReviewSkipObjectionOrmEntity } from '../entities/review-skip/review-skip.objection.orm-entity';

export class ReviewSkipsObjectionRepository {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly trxId: TrxId,
  ) {}
  private get trx() {
    return this.unitOfWork.getTrx(this.trxId);
  }
  private activeReviewers() {
    return this.trx(`${CoreTables.users} as eligible`)
      .select('eligible.id')
      .whereIn('eligible.role', [Role.reviewer, Role.admin]);
  }
  exclusion(reviewerId: string, reportColumn: string) {
    return this.trx(`${CoreTables.reportReviewSkips} as excluded`)
      .select('excluded.reportId')
      .whereColumn('excluded.reportId', reportColumn)
      .where('excluded.reviewerId', reviewerId);
  }
  private unskippedReviewers(reportColumn: string) {
    return this.activeReviewers().whereNotExists(
      this.trx(`${CoreTables.reportReviewSkips} as seen`)
        .select('seen.reportId')
        .whereColumn('seen.reportId', reportColumn)
        .whereColumn('seen.reviewerId', 'eligible.id'),
    );
  }
  async record(reportId: string, reviewerId: string, createdAt: Date) {
    await ReviewSkipObjectionOrmEntity.query(this.trx)
      .insert({ reportId, reviewerId, createdAt: createdAt.toISOString() })
      .onConflict(['reportId', 'reviewerId'])
      .ignore();
  }
  async clear(reportId: string): Promise<void> {
    await this.trx(CoreTables.reportReviewSkips)
      .where('reportId', reportId)
      .delete();
  }
  async resetIfCompleted(reportId: string): Promise<boolean> {
    // Caller holds the report row lock. One SQL snapshot defines the current roster,
    // including role changes, and atomically checks/deletes only transient exclusions.
    const removed = await this.trx(CoreTables.reportReviewSkips)
      .where('reportId', reportId)
      .whereExists(this.activeReviewers())
      .whereNotExists(
        this.unskippedReviewers(`${CoreTables.reportReviewSkips}.reportId`),
      )
      .delete();
    return removed > 0;
  }
  async findCompletedRounds(
    reviewerId: string,
    requestedId?: string,
  ): Promise<{ id: string }[]> {
    const qb = this.trx(`${CoreTables.reports} as r`)
      .select('r.id')
      .where('r.status', ReportStatus.pending)
      .whereExists(this.exclusion(reviewerId, 'r.id'))
      .whereExists(this.activeReviewers())
      .whereNotExists(this.unskippedReviewers('r.id'))
      .orderBy('r.submittedAt', 'asc', 'last')
      .orderBy('r.id', 'asc')
      .limit(25)
      .forUpdate('r')
      .skipLocked();
    if (requestedId) qb.where('r.id', requestedId);
    return qb;
  }
}
