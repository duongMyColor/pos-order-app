import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Bridge } from './bridge';
import type { Config } from './config';
import { PrintedLog } from './state';
import { parsePrinter } from './ui';

describe('print bridge', () => {
  it('in mỗi job_id đúng 1 lần (PRN-03 chống trùng)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pb-'));
    const cfg: Config = { server: 'http://x', token: '', printer: { type: 'dir', path: join(dir, 'out') }, ui_port: 0 };
    const log = new PrintedLog(join(dir, 'queue.json'));
    const b = new Bridge(() => cfg, log);
    const job = { job_id: 'j1', payload: Buffer.from('hello').toString('base64') };
    b.enqueue(job);
    b.enqueue(job); // gửi lại khi chưa in xong
    await new Promise((r) => setTimeout(r, 50));
    b.enqueue(job); // gửi lại sau khi đã in
    await new Promise((r) => setTimeout(r, 50));
    expect(readdirSync(join(dir, 'out'))).toHaveLength(1);
    expect(new PrintedLog(join(dir, 'queue.json')).has('j1')).toBe(true);
  });

  it('kiểm tra cấu hình máy in', () => {
    expect(parsePrinter(new URLSearchParams('type=tcp&host=192.168.1.9&port=9100'))).toEqual({ type: 'tcp', host: '192.168.1.9', port: 9100 });
    expect(parsePrinter(new URLSearchParams('type=tcp&host=a b&port=9100'))).toBeNull();
    expect(parsePrinter(new URLSearchParams('type=tcp&host=x&port=99999'))).toBeNull();
    expect(parsePrinter(new URLSearchParams('type=file&path='))).toBeNull();
  });
});
