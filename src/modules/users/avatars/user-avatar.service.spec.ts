const sharp: typeof import('sharp').default = require('sharp');
jest.mock('sharp', () =>
  jest.fn(() => {
    const pipeline: any = {
      metadata: jest.fn(async () => ({ format: 'png' })),
      toBuffer: jest.fn(async () => Buffer.from('optimized-webp')),
    };
    for (const method of ['rotate', 'resize', 'webp', 'raw'])
      pipeline[method] = jest.fn(() => pipeline);
    return pipeline;
  }),
);
import { Logger } from '@nestjs/common';
import {
  UserAvatarService,
  AVATAR_MAX_BYTES,
  isAvatarKey,
} from './user-avatar.service';
const USER = '00000000-0000-4000-8000-000000000001';
const OLD = `avatars/${USER}/00000000-0000-4000-8000-000000000002.png`;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
const file = (buffer = PNG) => ({
  buffer,
  size: buffer.length,
  originalname: 'personal-name.svg',
  mimetype: 'image/png',
});
function fixture(enabled = true, avatarKey: string | null = OLD) {
  const state: any = {
    id: USER,
    avatarKey,
    avatarVersion: 'v1',
    avatarCleanupKeys: [],
  };
  const repo = {
    avatarState: jest.fn(async (_id: string) => ({
      ...state,
      avatarCleanupKeys: [...state.avatarCleanupKeys],
    })),
    swapAvatar: jest.fn(async (before: any, key: string | null) => {
      if (state.avatarVersion !== before.avatarVersion) return false;
      if (state.avatarKey) state.avatarCleanupKeys.push(state.avatarKey);
      state.avatarKey = key;
      state.avatarVersion += '-next';
      return true;
    }),
    cleanupKeys: jest.fn(async (_id: string) => [...state.avatarCleanupKeys]),
    enqueueUnused: jest.fn(async (_id: string, key: string) => {
      state.avatarCleanupKeys.push(key);
    }),
    clearCleanupKey: jest.fn(async (_id: string, key: string) => {
      state.avatarCleanupKeys = state.avatarCleanupKeys.filter(
        (k) => k !== key,
      );
    }),
  };
  const storage = {
    upload: jest.fn(async (..._args: any[]) => undefined),
    delete: jest.fn(async (_key: string) => undefined),
    signedGetUrl: jest.fn(async (key: string) => `https://signed.test/${key}`),
  };
  const service = new UserAvatarService(
    repo as any,
    storage as any,
    { get: () => ({ enabled }) } as any,
  );
  return { state, repo, storage, service };
}
describe('Private own avatars (S3 and DB mocked)', () => {
  beforeEach(() =>
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
  );
  afterEach(() => jest.restoreAllMocks());
  it('uploads detected content with a unique own key, persists it, then deletes the old key', async () => {
    const f = fixture();
    const response = await f.service.upload(USER, file());
    const [key, body, mime] = f.storage.upload.mock.calls[0];
    expect(isAvatarKey(key, USER)).toBe(true);
    expect(key).not.toContain('personal-name');
    expect(body).toEqual(Buffer.from('optimized-webp'));
    expect(mime).toBe('image/webp');
    expect(f.storage.delete).toHaveBeenCalledWith(OLD);
    expect(f.storage.upload.mock.invocationCallOrder[0]).toBeLessThan(
      f.repo.swapAvatar.mock.invocationCallOrder[0],
    );
    expect(f.repo.swapAvatar.mock.invocationCallOrder[0]).toBeLessThan(
      f.storage.delete.mock.invocationCallOrder[0],
    );
    expect(response.avatarUrl).toContain(key);
    expect(response).not.toHaveProperty('avatarKey');
  });
  it('orients and fits avatars inside 512 px without enlargement or flattening transparency', async () => {
    const f = fixture();
    await f.service.upload(USER, file());
    const pipeline = jest.mocked(sharp).mock.results.slice(-1)[0].value;
    expect(pipeline.rotate).toHaveBeenCalledWith();
    expect(pipeline.resize).toHaveBeenCalledWith({
      width: 512,
      height: 512,
      fit: 'inside',
      withoutEnlargement: true,
    });
    expect(pipeline.webp).toHaveBeenCalledWith({ quality: 82 });
    expect(pipeline).not.toHaveProperty('flatten');
    expect(pipeline).not.toHaveProperty('keepMetadata');
  });
  it('rejects a failed decoder before writing S3 and retains the old avatar', async () => {
    const f = fixture();
    jest.mocked(sharp).mockImplementationOnce(() => {
      throw new Error('corrupt');
    });
    await expect(f.service.upload(USER, file())).rejects.toMatchObject({
      status: 400,
    });
    expect(f.state.avatarKey).toBe(OLD);
    expect(f.storage.upload).not.toHaveBeenCalled();
  });
  it('does not overwrite a winner from a concurrent upload and removes only its losing object', async () => {
    const f = fixture();
    const winner = `avatars/${USER}/00000000-0000-4000-8000-000000000003.png`;
    f.storage.upload.mockImplementation(async () => {
      f.state.avatarKey = winner;
      f.state.avatarVersion = 'v2';
    });
    await expect(f.service.upload(USER, file())).rejects.toMatchObject({
      status: 409,
    });
    expect(f.state.avatarKey).toBe(winner);
    expect(f.storage.delete).toHaveBeenCalledWith(
      f.storage.upload.mock.calls[0][0],
    );
    expect(f.storage.delete).not.toHaveBeenCalledWith(winner);
    expect(f.storage.delete).not.toHaveBeenCalledWith(OLD);
  });
  it('imports a first Telegram avatar only for the untouched initial revision', async () => {
    const f = fixture(true, null);
    await f.service.importInitial(USER, 'v1', file());
    expect(f.storage.upload).toHaveBeenCalled();
    const custom = fixture(true, OLD);
    await custom.service.importInitial(USER, 'v1', file());
    expect(custom.storage.upload).not.toHaveBeenCalled();
    const changed = fixture(true, null);
    changed.state.avatarVersion = 'changed';
    await changed.service.importInitial(USER, 'v1', file());
    expect(changed.storage.upload).not.toHaveBeenCalled();
  });
  it('keeps the existing avatar after S3 upload failure', async () => {
    const f = fixture();
    f.storage.upload.mockRejectedValue(new Error('S3 failed'));
    await expect(f.service.upload(USER, file())).rejects.toThrow('S3 failed');
    expect(f.state.avatarKey).toBe(OLD);
    expect(f.repo.swapAvatar).not.toHaveBeenCalled();
  });
  it('cleans the newly uploaded object after a failed database update', async () => {
    const f = fixture();
    f.repo.swapAvatar.mockRejectedValue(new Error('DB failed'));
    await expect(f.service.upload(USER, file())).rejects.toThrow('DB failed');
    expect(f.state.avatarKey).toBe(OLD);
    expect(f.storage.delete).toHaveBeenCalledWith(
      f.storage.upload.mock.calls[0][0],
    );
    expect(f.storage.delete).not.toHaveBeenCalledWith(OLD);
  });
  it('keeps a potentially committed new object after an ambiguous database response', async () => {
    const f = fixture();
    f.repo.swapAvatar.mockImplementation(async (_before, key) => {
      f.state.avatarKey = key;
      throw new Error('commit response lost');
    });
    await expect(f.service.upload(USER, file())).rejects.toThrow();
    expect(f.storage.delete).not.toHaveBeenCalled();
  });
  it('persists an unused key for retry when its physical deletion fails', async () => {
    const f = fixture();
    f.storage.upload.mockRejectedValue(new Error('PUT timeout'));
    f.storage.delete.mockRejectedValue(new Error('DELETE failed'));
    await expect(f.service.upload(USER, file())).rejects.toThrow();
    expect(f.repo.enqueueUnused).toHaveBeenCalledWith(
      USER,
      f.storage.upload.mock.calls[0][0],
    );
  });
  it('never returns the old avatar if old-object deletion fails after replacement', async () => {
    const f = fixture();
    f.storage.delete.mockRejectedValue(new Error('cleanup failed'));
    const response = await f.service.upload(USER, file());
    expect(f.state.avatarKey).not.toBe(OLD);
    expect(response.avatarUrl).toContain(f.state.avatarKey);
    expect(f.state.avatarCleanupKeys).toContain(OLD);
  });
  it('clears the avatar first, retains failed cleanup metadata, and retries on repeated DELETE', async () => {
    const f = fixture();
    f.storage.delete.mockRejectedValueOnce(new Error('offline'));
    expect(await f.service.remove(USER)).toEqual({ avatarUrl: null });
    expect(f.state.avatarKey).toBeNull();
    expect(f.state.avatarCleanupKeys).toContain(OLD);
    expect(await f.service.ownUrl(USER)).toEqual({ avatarUrl: null });
    expect(f.storage.signedGetUrl).not.toHaveBeenCalled();
    await f.service.remove(USER);
    expect(f.state.avatarCleanupKeys).toEqual([]);
    expect(f.storage.delete).toHaveBeenCalledTimes(2);
  });
  it('invalidates in-flight uploads even if DELETE starts with no current avatar', async () => {
    const f = fixture(true, null);
    const before = await f.repo.avatarState(USER);
    await f.service.remove(USER);
    expect(await f.repo.swapAvatar(before, 'late-key')).toBe(false);
  });
  it('refuses a stale deletion after another request changes the avatar', async () => {
    const f = fixture();
    f.repo.swapAvatar.mockResolvedValue(false);
    await expect(f.service.remove(USER)).rejects.toMatchObject({ status: 409 });
    expect(f.storage.delete).not.toHaveBeenCalled();
  });
  it("never signs or deletes another user's key", async () => {
    const f = fixture();
    f.state.avatarCleanupKeys = ['avatars/foreign/file.png'];
    expect(await f.service.url(USER, 'avatars/foreign/file.png')).toBeNull();
    await f.service.remove(USER);
    expect(f.storage.delete).not.toHaveBeenCalledWith(
      'avatars/foreign/file.png',
    );
  });
  it('handles missing/disabled/broken signing gracefully while refusing disabled uploads', async () => {
    const off = fixture(false);
    expect(await off.service.url(USER, OLD)).toBeNull();
    await expect(off.service.upload(USER, file())).rejects.toMatchObject({
      status: 503,
    });
    expect(off.storage.upload).not.toHaveBeenCalled();
    const f = fixture();
    f.storage.signedGetUrl.mockRejectedValue(new Error('S3 unavailable'));
    expect(await f.service.url(USER, OLD)).toBeNull();
    expect(await f.service.url(USER, null)).toBeNull();
  });
  it('rejects oversized and unsupported bytes regardless of supplied MIME', async () => {
    const f = fixture();
    await expect(
      f.service.upload(USER, file(Buffer.alloc(AVATAR_MAX_BYTES + 1))),
    ).rejects.toMatchObject({ status: 413 });
    await expect(
      f.service.upload(USER, {
        buffer: Buffer.from('<svg/>'),
        size: 6,
        mimetype: 'image/png',
      }),
    ).rejects.toMatchObject({ status: 415 });
    expect(f.storage.upload).not.toHaveBeenCalled();
  });
  it('accepts exactly 10 MB with a supported content signature', async () => {
    const f = fixture();
    const bytes = Buffer.alloc(AVATAR_MAX_BYTES);
    PNG.copy(bytes);
    await f.service.upload(USER, file(bytes));
    expect(f.storage.upload).toHaveBeenCalled();
  });
});
