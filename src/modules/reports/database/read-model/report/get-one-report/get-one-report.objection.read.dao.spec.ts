import { Model } from 'objection';
import { GetOneReportQuery } from '@modules/reports/queries';
import { GetOneReportObjectionReadDao } from './get-one-report.objection.read.dao';

describe('Report detail author privacy', () => {
  afterEach(() => jest.restoreAllMocks());
  it('scopes the full author-bearing response to the requesting owner', async () => {
    const qb: any = {};
    for (const method of [
      'select',
      'innerJoin',
      'leftJoin',
      'where',
      'whereNull',
    ])
      qb[method] = jest.fn(() => qb);
    qb.first = jest.fn(async () => undefined);
    const knex: any = {
      from: jest.fn(() => qb),
      raw: jest.fn(() => 'expression'),
    };
    jest.spyOn(Model, 'knex').mockReturnValue(knex);
    const result = await new GetOneReportObjectionReadDao().query(
      new GetOneReportQuery({
        params: { id: 'report-id', userId: 'requesting-owner' },
      }),
    );
    expect(qb.where).toHaveBeenCalledWith('r.id', 'report-id');
    expect(qb.where).toHaveBeenCalledWith('r.userId', 'requesting-owner');
    expect(result.isErr).toBe(true);
  });
});
