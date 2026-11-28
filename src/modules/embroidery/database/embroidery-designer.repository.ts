import { Injectable } from '@nestjs/common';
import { Model } from 'objection';
import { Knex } from 'knex';
import { EmbroideryDesignerObjectionOrmEntity as Designer } from './entities';
import {
  aliasSimilarity,
  literalPattern,
  normalizedColumn,
} from './embroidery-project.repository';
import { normalizeSearch } from '../project-rules';

@Injectable()
export class EmbroideryDesignerRepository {
  private search(db: Knex, name?: string) {
    const q = Designer.query(db).alias('d');
    if (name)
      q.where((builder) => {
        builder
          .whereRaw('(? LIKE ? OR ? % ?)', [
            normalizedColumn(db, 'd.name'),
            literalPattern(name),
            normalizedColumn(db, 'd.name'),
            normalizeSearch(name),
          ])
          .orWhereExists(
            db('embroideryDesignerAliases as a')
              .select(db.raw('1'))
              .whereRaw('?? = ??', ['a.designerId', 'd.id'])
              .whereRaw('(? LIKE ? OR ? % ?)', [
                normalizedColumn(db, 'a.name'),
                literalPattern(name),
                normalizedColumn(db, 'a.name'),
                normalizeSearch(name),
              ]),
          );
      });
    return q;
  }
  async list(name?: string, page = 1) {
    return Model.knex().transaction(
      async (trx) => {
        const q = this.search(trx, name);
        const total = await q.clone().resultSize();
        if (name)
          q.orderBy(
            trx.raw('greatest(coalesce(similarity(?, ?), 0), ?)', [
              normalizedColumn(trx, 'd.name'),
              normalizeSearch(name),
              aliasSimilarity(trx, 'd.id', name),
            ]),
            'desc',
          );
        const rows = await q
          .select('d.id', 'd.name')
          .orderBy('d.name')
          .orderBy('d.id')
          .limit(24)
          .offset((page - 1) * 24);
        return {
          data: rows.map((row) => ({ id: row.id, name: row.name })),
          total,
          page,
          limit: 24,
        };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }
  async createOrFind(name: string) {
    return Model.knex().transaction(
      async (trx) => {
        // Serializes exact checks across both canonical names and aliases before insertion.
        await trx.raw(
          "SELECT pg_advisory_xact_lock(hashtext('embroidery:designer:create'))",
        );
        const normalized = normalizeSearch(name);
        const exact = await Designer.query(trx)
          .alias('d')
          .where((builder) => {
            builder
              .whereRaw(
                "translate(lower(regexp_replace(btrim(d.name), '\\s+', ' ', 'g')), 'ё', 'е') = ?",
                [normalized],
              )
              .orWhereExists(
                trx('embroideryDesignerAliases as a')
                  .select(trx.raw('1'))
                  .whereRaw('?? = ??', ['a.designerId', 'd.id'])
                  .whereRaw(
                    "translate(lower(regexp_replace(btrim(a.name), '\\s+', ' ', 'g')), 'ё', 'е') = ?",
                    [normalized],
                  ),
              );
          })
          .orderBy('d.id')
          .first();
        if (exact)
          return {
            designer: { id: exact.id, name: exact.name },
            created: false,
            suggestions: [],
          };
        const similar = await this.search(trx, name)
          .select('d.id', 'd.name')
          .orderBy(
            trx.raw('greatest(coalesce(similarity(?, ?), 0), ?)', [
              normalizedColumn(trx, 'd.name'),
              normalized,
              aliasSimilarity(trx, 'd.id', name),
            ]),
            'desc',
          )
          .orderBy('d.id')
          .limit(5);
        const row = await Designer.query(trx).insert({ name });
        return {
          designer: { id: row.id, name: row.name },
          created: true,
          suggestions: similar.map((s) => ({ id: s.id, name: s.name })),
        };
      },
      { isolationLevel: 'read committed' },
    );
  }
}
