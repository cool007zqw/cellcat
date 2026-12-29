// 私钥 / 调试账户等敏感操作的追加式审计日志。
// 只记录事件元数据，绝不记录私钥、session token、PIN 或交易原文。
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './beta-store.mjs';

export const AUDIT_FILE = process.env.CELLCAT_AUDIT_FILE || join(DATA_DIR, 'audit.log');

/** 写一条审计事件。写入失败只打 stderr，绝不影响主流程。 */
export function audit(event, meta = {}) {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    appendFileSync(
      AUDIT_FILE,
      JSON.stringify({ at: new Date().toISOString(), event, ...meta }) + '\n',
      { encoding: 'utf8', mode: 0o600 },
    );
  } catch (e) {
    console.error('[audit] 写入审计日志失败:', e?.message || e);
  }
}
