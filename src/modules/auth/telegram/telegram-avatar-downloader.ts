import { Injectable } from '@nestjs/common';
import { lookup } from 'dns/promises';
import { request } from 'https';
import { BlockList, isIP } from 'net';
import { IncomingMessage } from 'http';
import { AVATAR_MAX_BYTES } from '@modules/users/avatars/user-avatar.service';
import {
  detectReportImage,
  ReportImageUpload,
} from '@modules/reports/photos/report-image';

const blocked = new BlockList();
for (const [ip, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(ip, prefix, 'ipv4');
blocked.addAddress('168.63.129.16', 'ipv4'); // Azure platform/metadata virtual address.
for (const [ip, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  blocked.addSubnet(ip, prefix, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
export function isPublicAvatarAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4
    ? !blocked.check(address, 'ipv4')
    : family === 6 &&
        globalV6.check(address, 'ipv6') &&
        !blocked.check(address, 'ipv6');
}
export function checkedAvatarUrl(value: string): URL {
  if (typeof value !== 'string' || value.length > 2048)
    throw new Error('AVATAR_UNSAFE_URL');
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !url.hostname ||
    /(^|\.)(localhost|local|internal|test|onion)$/.test(url.hostname) ||
    url.hostname.endsWith('.home.arpa')
  )
    throw new Error('AVATAR_UNSAFE_URL');
  url.hash = '';
  return url;
}
@Injectable()
export class TelegramAvatarDownloader {
  async download(value: string): Promise<ReportImageUpload> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      let url = checkedAvatarUrl(value);
      for (let redirects = 0; redirects <= 2; redirects++) {
        const host = url.hostname.replace(/^\[|\]$/g, '');
        const family = isIP(host);
        const addresses = family
          ? [{ address: host, family }]
          : await this.resolve(host, controller.signal);
        if (
          !addresses.length ||
          addresses.some(
            (r) =>
              !isPublicAvatarAddress(r.address) || r.family !== isIP(r.address),
          )
        )
          throw new Error('AVATAR_UNSAFE_ADDRESS');
        const response = await this.pinnedRequest(
          url,
          addresses[0],
          controller.signal,
        );
        if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
          response.destroy();
          if (redirects === 2 || !response.headers.location)
            throw new Error('AVATAR_REDIRECT_LIMIT');
          url = checkedAvatarUrl(new URL(response.headers.location, url).href);
          continue;
        }
        if (response.statusCode !== 200) {
          response.destroy();
          throw new Error('AVATAR_DOWNLOAD_FAILED');
        }
        const declared = response.headers['content-length'];
        if (
          declared !== undefined &&
          (!/^\d+$/.test(declared) || Number(declared) > AVATAR_MAX_BYTES)
        ) {
          response.destroy();
          throw new Error('AVATAR_TOO_LARGE');
        }
        const chunks: Buffer[] = [];
        let size = 0;
        try {
          for await (const chunk of response) {
            const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            size += bytes.length;
            if (size > AVATAR_MAX_BYTES) throw new Error('AVATAR_TOO_LARGE');
            chunks.push(bytes);
          }
        } catch (error) {
          response.destroy();
          throw error;
        }
        const file = {
          buffer: Buffer.concat(chunks, size),
          size,
          mimetype: response.headers['content-type'],
        };
        detectReportImage(file, AVATAR_MAX_BYTES);
        return file;
      }
      throw new Error('AVATAR_REDIRECT_LIMIT');
    } finally {
      clearTimeout(timer);
    }
  }
  private async resolve(host: string, signal: AbortSignal) {
    // DNS is resolved once; the HTTPS connection uses the selected address, never a second resolution.
    let stop: () => void;
    try {
      return await Promise.race([
        lookup(host, { all: true, verbatim: true }),
        new Promise<never>((_resolve, reject) => {
          stop = () => reject(new Error('AVATAR_DOWNLOAD_TIMEOUT'));
          signal.addEventListener('abort', stop, { once: true });
          if (signal.aborted) stop();
        }),
      ]);
    } finally {
      if (stop) signal.removeEventListener('abort', stop);
    }
  }
  private pinnedRequest(
    url: URL,
    record: { address: string; family: number },
    signal: AbortSignal,
  ): Promise<IncomingMessage> {
    return new Promise((resolve, reject) => {
      const req = request(
        url,
        {
          agent: false,
          signal,
          rejectUnauthorized: true,
          maxHeaderSize: 8192,
          family: record.family,
          servername: isIP(url.hostname.replace(/^\[|\]$/g, ''))
            ? undefined
            : url.hostname,
          headers: {
            Accept: 'image/jpeg,image/png,image/webp',
            'Accept-Encoding': 'identity',
          },
          lookup: ((_host: string, options: any, callback: any) => {
            if (options?.all) callback(null, [record]);
            else callback(null, record.address, record.family);
          }) as any,
        },
        resolve,
      );
      req.on('error', reject);
      req.end();
    });
  }
}
