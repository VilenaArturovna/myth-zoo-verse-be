import { lookup } from 'dns/promises';
import { request } from 'https';
import { Readable } from 'stream';
import { EventEmitter } from 'events';
import {
  TelegramAvatarDownloader,
  checkedAvatarUrl,
  isPublicAvatarAddress,
} from './telegram-avatar-downloader';
import { AVATAR_MAX_BYTES } from '@modules/users/avatars/user-avatar.service';
jest.mock('dns/promises', () => ({ lookup: jest.fn() }));
jest.mock('https', () => ({ request: jest.fn() }));
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
function response(body: Buffer[] = [PNG], status = 200, headers: any = {}) {
  return Object.assign(Readable.from(body), { statusCode: status, headers });
}
describe('Verified Telegram avatar downloader (DNS/HTTPS mocked)', () => {
  let responses: any[];
  beforeEach(() => {
    jest.clearAllMocks();
    responses = [response()];
    jest
      .mocked(lookup)
      .mockResolvedValue([{ address: '8.8.8.8', family: 4 }] as any);
    jest.mocked(request).mockImplementation(((
      _url: any,
      options: any,
      callback: any,
    ) => {
      const req: any = new EventEmitter();
      req.end = () => queueMicrotask(() => callback(responses.shift()));
      return req;
    }) as any);
  });
  afterEach(() => jest.useRealTimers());
  it('pins the public DNS result for the actual TLS connection, preventing a second lookup/rebinding', async () => {
    const f = new TelegramAvatarDownloader();
    const file = await f.download('https://cdn.example.org/photo.png');
    expect(file.buffer).toEqual(PNG);
    expect(lookup).toHaveBeenCalledTimes(1);
    const options: any = jest.mocked(request).mock.calls[0][1];
    const callback = jest.fn();
    options.lookup('cdn.example.org', { all: true }, callback);
    expect(callback).toHaveBeenCalledWith(null, [
      { address: '8.8.8.8', family: 4 },
    ]);
    expect(options).toMatchObject({
      agent: false,
      rejectUnauthorized: true,
      servername: 'cdn.example.org',
      family: 4,
      maxHeaderSize: 8192,
    });
  });
  it.each([
    'http://example.org/a',
    'file:///tmp/a',
    'https://user:pass@example.org/a',
    'https://127.0.0.1/a',
    'https://2130706433/a',
    'https://[::1]/a',
    'https://169.254.169.254/a',
    'https://168.63.129.16/a',
    'https://example.org:8443/a',
  ])('blocks unsafe URL %s', async (url) => {
    await expect(
      new TelegramAvatarDownloader().download(url),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
  it.each([
    '0.0.0.0',
    '10.0.0.1',
    '100.100.100.200',
    '172.16.0.1',
    '192.168.1.1',
    '198.18.0.1',
    '224.0.0.1',
    '::ffff:127.0.0.1',
    'fc00::1',
    'fe80::1',
    '2001:db8::1',
    '2002:7f00:1::1',
    '::',
  ])('rejects non-public address %s', (ip) => {
    expect(isPublicAvatarAddress(ip)).toBe(false);
  });
  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])(
    'recognizes a global address %s',
    (ip) => {
      expect(isPublicAvatarAddress(ip)).toBe(true);
    },
  );
  it('rejects a hostname if any DNS answer is private', async () => {
    jest.mocked(lookup).mockResolvedValue([
      { address: '8.8.8.8', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ] as any);
    await expect(
      new TelegramAvatarDownloader().download('https://cdn.example.org/a'),
    ).rejects.toThrow('UNSAFE_ADDRESS');
    expect(request).not.toHaveBeenCalled();
  });
  it('checks every redirect destination and refuses a redirect to private metadata', async () => {
    responses = [
      response([], 302, { location: 'https://169.254.169.254/latest' }),
    ];
    await expect(
      new TelegramAvatarDownloader().download('https://cdn.example.org/a'),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('allows a bounded HTTPS redirect to another validated public address', async () => {
    responses = [
      response([], 302, { location: 'https://cdn2.example.org/photo' }),
      response(),
    ];
    expect(
      (
        await new TelegramAvatarDownloader().download(
          'https://cdn.example.org/a',
        )
      ).size,
    ).toBe(PNG.length);
    expect(lookup).toHaveBeenCalledTimes(2);
  });
  it('limits redirect loops to two redirects', async () => {
    responses = Array.from({ length: 3 }, () =>
      response([], 302, { location: '/again' }),
    );
    await expect(
      new TelegramAvatarDownloader().download('https://cdn.example.org/a'),
    ).rejects.toThrow('REDIRECT_LIMIT');
    expect(request).toHaveBeenCalledTimes(3);
  });
  it('caps streaming bytes even when Content-Length is absent or understated', async () => {
    responses = [
      response([Buffer.alloc(AVATAR_MAX_BYTES), Buffer.alloc(1)], 200, {
        'content-length': '1',
      }),
    ];
    await expect(
      new TelegramAvatarDownloader().download('https://cdn.example.org/a'),
    ).rejects.toThrow('TOO_LARGE');
  });
  it('rejects excessive declared length before buffering the body', async () => {
    responses = [
      response([], 200, { 'content-length': String(AVATAR_MAX_BYTES + 1) }),
    ];
    await expect(
      new TelegramAvatarDownloader().download('https://cdn.example.org/a'),
    ).rejects.toThrow('TOO_LARGE');
  });
  it('checks the actual image format instead of trusting Content-Type', async () => {
    responses = [
      response([Buffer.from('<svg/>')], 200, { 'content-type': 'image/png' }),
    ];
    await expect(
      new TelegramAvatarDownloader().download('https://cdn.example.org/a'),
    ).rejects.toThrow();
  });
  it('times out unresolved DNS as part of the total download deadline', async () => {
    jest.useFakeTimers();
    jest.mocked(lookup).mockReturnValue(new Promise(() => undefined) as any);
    const pending = new TelegramAvatarDownloader().download(
      'https://cdn.example.org/a',
    );
    const assertion = expect(pending).rejects.toThrow('TIMEOUT');
    await jest.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(request).not.toHaveBeenCalled();
  });
});
