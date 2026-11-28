import knex from 'knex';
import {
  up,
  down,
} from '../../../../../database/migrations/core/20261115030000_report_stitch_grants';

describe('Stitch grants migration SQL (no database)', () => {
  afterEach(() => jest.restoreAllMocks());
  it('creates the journal with uniqueness, positive integers and restrictive FKs, without historical writes', async () => {
    const db = knex({ client: 'pg' }),
      statements: string[] = [];
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const queries = builder.toSQL();
            for (const query of Array.isArray(queries) ? queries : [queries])
              statements.push(query.sql);
            return undefined;
          },
        }) as any,
    );
    await up(db);
    const sql = statements.join('\n');
    expect(sql).toContain('create table "reportStitchGrants"');
    expect(sql).toContain('unique ("reportId")');
    expect(sql).toContain('report_stitch_grants_report_unique');
    expect(sql).toContain('"stitchesNormalized" integer not null');
    expect(sql).toContain('"stitchesNormalized" > 0');
    expect(sql).toContain('references "reports" ("id") on delete RESTRICT');
    expect(sql).toContain('references "users" ("id") on delete RESTRICT');
    expect(sql).toContain('BEFORE UPDATE OR DELETE');
    expect(sql).toContain('RAISE EXCEPTION');
    expect(
      statements.every((statement) => /^(create|alter)\b/i.test(statement)),
    ).toBe(true);
    expect(sql).not.toContain('totalStitches');
    expect(sql).not.toMatch(
      /\b(insert|update)\s+(into\s+)?(?:reports|users|"reports"|"users")\b/i,
    );
    await db.destroy();
  });
  it('refuses rollback of a nonempty journal', async () => {
    const db = knex({ client: 'pg' });
    const run = jest
      .spyOn(db.client, 'runner')
      .mockImplementation(
        () => ({ run: async () => ({ id: 'retained-grant' }) }) as any,
      );
    await expect(down(db)).rejects.toThrow('permanent');
    expect(run).toHaveBeenCalledTimes(1);
    await db.destroy();
  });
});
