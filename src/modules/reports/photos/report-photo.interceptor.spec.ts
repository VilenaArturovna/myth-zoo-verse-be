import { Readable } from 'stream';
import { FileInterceptor } from '@nestjs/platform-express';
import { reportPhotoUploadOptions } from './report-image';
function context(body: Buffer) {
  const req: any = Readable.from([body]);
  req.headers = {
    'content-type': 'multipart/form-data; boundary=photo-test',
    'content-length': String(body.length),
  };
  req.method = 'POST';
  return {
    req,
    ctx: {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}) }),
    } as any,
  };
}
function multipart(file: Buffer) {
  return Buffer.concat([
    Buffer.from(
      '--photo-test\r\nContent-Disposition: form-data; name="file"; filename="test.png"\r\nContent-Type: image/png\r\n\r\n',
    ),
    file,
    Buffer.from('\r\n--photo-test--\r\n'),
  ]);
}
describe('Bounded upload interceptor (stream unit tests, no HTTP server)', () => {
  it('accepts exactly one bounded file and the final multipart boundary', async () => {
    const Interceptor = FileInterceptor('file'),
      interceptor = new Interceptor(reportPhotoUploadOptions(128));
    const { req, ctx } = context(multipart(Buffer.alloc(64))),
      next = { handle: jest.fn(() => 'ok') };
    expect(await interceptor.intercept(ctx, next as any)).toBe('ok');
    expect(req.file.buffer.length).toBe(64);
    expect(next.handle).toHaveBeenCalled();
  });
  it('rejects an oversized stream before the route handler can run', async () => {
    const Interceptor = FileInterceptor('file'),
      interceptor = new Interceptor(reportPhotoUploadOptions(16));
    const { ctx } = context(multipart(Buffer.alloc(64))),
      next = { handle: jest.fn() };
    await expect(interceptor.intercept(ctx, next as any)).rejects.toMatchObject(
      { status: 413 },
    );
    expect(next.handle).not.toHaveBeenCalled();
  });
});
