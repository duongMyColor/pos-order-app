/**
 * Chống in trùng theo job_id (PRN-03 bước 4): server gửi lại sau 10s nếu chưa nhận ack,
 * Print Bridge nhớ các lệnh đã in trong queue.json (giữ 2 ngày, tối đa 2.000 lệnh).
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './config';

const FILE = join(DATA_DIR, 'queue.json');
const KEEP_MS = 2 * 24 * 3600_000;
const MAX = 2000;

export class PrintedLog {
  private done = new Map<string, number>();

  constructor(private file = FILE) {
    if (existsSync(this.file)) {
      try {
        const raw = JSON.parse(readFileSync(this.file, 'utf8')) as { done?: Array<[string, number]> };
        for (const [id, at] of raw.done ?? []) this.done.set(id, at);
      } catch {
        // file hỏng: bắt đầu lại, chấp nhận rủi ro in trùng 1 lần
      }
    }
  }

  has(jobId: string): boolean {
    return this.done.has(jobId);
  }

  add(jobId: string, at = Date.now()): void {
    this.done.set(jobId, at);
    const cutoff = at - KEEP_MS;
    for (const [id, t] of this.done) if (t < cutoff || this.done.size > MAX) this.done.delete(id);
    const tmp = this.file + '.tmp';
    writeFileSync(tmp, JSON.stringify({ done: [...this.done] }));
    renameSync(tmp, this.file);
  }

  get size(): number {
    return this.done.size;
  }
}
