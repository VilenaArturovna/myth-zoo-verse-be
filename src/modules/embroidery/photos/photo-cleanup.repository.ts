import { Injectable } from '@nestjs/common';
import { Model } from 'objection';
import { Knex } from 'knex';
import { randomUUID } from 'crypto';

export const PHOTO_CLEANUP_TABLE = 'embroideryPhotoCleanup';
export interface PhotoCleanupClaim {
  key: string;
  projectId: string;
  leaseToken: string;
}
@Injectable()
export class EmbroideryPhotoCleanupRepository {
  async stage(
    trx: Knex.Transaction,
    projectId: string,
    token: string,
    keys: string[],
  ) {
    await trx(PHOTO_CLEANUP_TABLE).insert(
      keys.map((key) => ({
        key,
        projectId,
        reservationToken: token,
        eligibleAt: trx.raw("clock_timestamp() + interval '1 hour'"),
        retainUntil: trx.raw("clock_timestamp() + interval '1 hour'"),
      })),
    );
  }
  async enqueue(trx: Knex.Transaction, projectId: string, keys: string[]) {
    if (keys.length)
      await trx(PHOTO_CLEANUP_TABLE)
        .insert(
          keys.map((key) => ({ key, projectId, eligibleAt: trx.fn.now() })),
        )
        .onConflict('key')
        .ignore();
  }
  async reserveForPublish(
    trx: Knex.Transaction,
    token: string,
    keys: string[],
  ): Promise<boolean> {
    const rows = await trx(PHOTO_CLEANUP_TABLE)
      .whereIn('key', keys)
      .where({ reservationToken: token })
      .whereNull('leaseToken')
      .whereRaw('"eligibleAt" > clock_timestamp()')
      .forUpdate()
      .select('key');
    return rows.length === keys.length;
  }
  async published(trx: Knex.Transaction, token: string, keys: string[]) {
    await trx(PHOTO_CLEANUP_TABLE)
      .where({ reservationToken: token })
      .whereIn('key', keys)
      .delete();
  }
  async abandon(projectId: string, token: string, keys: string[]) {
    const db = Model.knex();
    // PUT/COMMIT errors can be ambiguous. Keep a durable tombstone for an hour so a
    // late remote PUT is collected again; do not delete a referenced file in this path.
    await db(PHOTO_CLEANUP_TABLE)
      .insert(
        keys.map((key) => ({
          key,
          projectId,
          reservationToken: token,
          eligibleAt: db.fn.now(),
          retainUntil: db.raw("clock_timestamp() + interval '1 hour'"),
        })),
      )
      .onConflict('key')
      .merge({
        eligibleAt: db.fn.now(),
        retainUntil: db.raw("clock_timestamp() + interval '1 hour'"),
      })
      .where(`${PHOTO_CLEANUP_TABLE}.reservationToken`, token);
  }
  private available() {
    return Model.knex()(PHOTO_CLEANUP_TABLE)
      .whereRaw('"eligibleAt" <= clock_timestamp()')
      .where((q) =>
        q
          .whereNull('leaseUntil')
          .orWhereRaw('"leaseUntil" <= clock_timestamp()'),
      );
  }
  async candidates(
    projectId?: string,
    limit = 25,
  ): Promise<{ key: string; projectId: string }[]> {
    const q = this.available()
      .select('key', 'projectId')
      .orderBy('eligibleAt')
      .orderBy('key')
      .limit(limit);
    if (projectId) q.where({ projectId });
    return q;
  }
  async claim(key: string): Promise<PhotoCleanupClaim | undefined> {
    const rows = await this.available()
      .where({ key })
      .update({
        leaseToken: randomUUID(),
        leaseUntil: Model.knex().raw(
          "clock_timestamp() + interval '5 minutes'",
        ),
      })
      .returning(['key', 'projectId', 'leaseToken']);
    return rows[0];
  }
  private claimed(claim: PhotoCleanupClaim) {
    return Model.knex()(PHOTO_CLEANUP_TABLE)
      .where({ key: claim.key, leaseToken: claim.leaseToken })
      .whereRaw('"leaseUntil" > clock_timestamp()');
  }
  private references(db: Knex, key: string) {
    return db.raw(
      `(EXISTS (SELECT 1 FROM "embroideryPhotos" WHERE "imageKey" = ? OR "thumbnailKey" = ?)
      OR EXISTS (SELECT 1 FROM "embroideryWishlist" WHERE "coverKey" = ? OR "coverThumbnailKey" = ?))`,
      [key, key, key, key],
    );
  }
  async refreshUnused(claim: PhotoCleanupClaim): Promise<boolean> {
    const db = Model.knex();
    const count = await this.claimed(claim)
      .whereRaw('NOT ?', [this.references(db, claim.key)])
      .update({
        leaseUntil: db.raw("clock_timestamp() + interval '5 minutes'"),
      });
    return count === 1;
  }
  async finish(claim: PhotoCleanupClaim) {
    const removed = await this.claimed(claim)
      .where((q) =>
        q
          .whereNull('retainUntil')
          .orWhereRaw('"retainUntil" <= clock_timestamp()'),
      )
      .delete();
    if (!removed) await this.release(claim);
  }
  async release(claim: PhotoCleanupClaim) {
    await this.claimed(claim).update({
      leaseToken: null,
      leaseUntil: null,
      eligibleAt: Model.knex().raw("clock_timestamp() + interval '5 minutes'"),
    });
  }
}
