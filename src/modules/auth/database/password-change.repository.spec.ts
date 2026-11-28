import knex from 'knex';
import { AuthRepository } from './auth.repository';
import { AuthUnitOfWork, AuthCommand, AuthCommandHandler } from '../commands';
function query(first?: any) {
  const q: any = {};
  for (const method of ['where', 'whereNot', 'whereNull', 'forUpdate'])
    q[method] = jest.fn(() => q);
  q.first = jest.fn(async () => first);
  q.update = jest.fn(async (_patch: any) => 1);
  return q;
}
function fixture(hash = 'old-hash') {
  const owner = query({
      id: 'owner',
      passwordHash: hash,
      email: 'user@example.org',
    }),
    session = query({ id: 'current-session' });
  const update = query(),
    revoke = query(),
    tokens = query();
  const trx: any = jest
    .fn()
    .mockReturnValueOnce(owner)
    .mockReturnValueOnce(session)
    .mockReturnValueOnce(update)
    .mockReturnValueOnce(revoke)
    .mockReturnValueOnce(tokens);
  trx.raw = jest.fn(async () => ({
    rows: [{ now: new Date('2026-11-22T10:00:00Z') }],
  }));
  trx.commit = jest.fn(async () => undefined);
  trx.rollback = jest.fn(async () => undefined);
  const repo = new AuthRepository(trx);
  return { owner, session, update, revoke, tokens, trx, repo };
}
describe('Password credential transaction contracts', () => {
  it('locks user first, checks the live session, conditionally updates the hash and revokes only other sessions', async () => {
    const f = fixture();
    await f.repo.changePassword(
      'owner',
      'old-hash',
      'new-hash',
      'current-session',
    );
    expect(f.owner.forUpdate).toHaveBeenCalled();
    expect(f.session.where).toHaveBeenCalledWith({
      id: 'current-session',
      userId: 'owner',
    });
    expect(f.update.where).toHaveBeenCalledWith({
      id: 'owner',
      passwordHash: 'old-hash',
    });
    expect(f.update.update).toHaveBeenCalledWith(
      expect.objectContaining({
        passwordHash: 'new-hash',
        refreshTokenHash: null,
      }),
    );
    expect(f.revoke.where).toHaveBeenCalledWith({ userId: 'owner' });
    expect(f.revoke.whereNot).toHaveBeenCalledWith('id', 'current-session');
    expect(f.tokens.where).toHaveBeenCalledWith({
      userId: 'owner',
      purpose: 'reset-password',
    });
    const patch = f.update.update.mock.calls[0][0];
    for (const key of [
      'tgId',
      'email',
      'firstName',
      'username',
      'avatarKey',
      'role',
      'totalStitches',
    ])
      expect(patch).not.toHaveProperty(key);
  });
  it('rejects another change/reset committed after old-password verification', async () => {
    const f = fixture('already-changed');
    await expect(
      f.repo.changePassword('owner', 'old-hash', 'new-hash', 'current-session'),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.update.update).not.toHaveBeenCalled();
    expect(f.revoke.update).not.toHaveBeenCalled();
  });
  it('rejects a revoked current session before changing the credential', async () => {
    const f = fixture();
    f.session.first.mockResolvedValue(undefined);
    await expect(
      f.repo.changePassword('owner', 'old-hash', 'new-hash', 'current-session'),
    ).rejects.toMatchObject({ status: 401 });
    expect(f.update.update).not.toHaveBeenCalled();
  });
  it('rolls back the credential update if revoking other sessions fails in the same UoW', async () => {
    const f = fixture();
    f.revoke.update.mockRejectedValue(new Error('session write failed'));
    const uow = new AuthUnitOfWork();
    (uow as any).transactions.set('tx', f.trx);
    const result = await new AuthCommandHandler(uow).execute(
      new AuthCommand({
        trxId: 'tx',
        payload: {
          action: 'changePassword',
          args: ['owner', 'old-hash', 'new-hash', 'current-session'],
        },
      }),
    );
    expect(result.isErr).toBe(true);
    expect(f.update.update).toHaveBeenCalled();
    expect(f.trx.rollback).toHaveBeenCalled();
    expect(f.trx.commit).not.toHaveBeenCalled();
  });
});
