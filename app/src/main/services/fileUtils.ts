import fs from 'node:fs';
import path from 'node:path';

// Wait a short time so Windows can release a file lock (antivirus, previous handle).
function sleep(ms: number): Promise<void> { return new Promise((r) => setTimeout(r, ms)); }

export function isLockError(err: any): boolean {
  const code = String(err?.code || '');
  return code === 'EPERM' || code === 'EBUSY' || code === 'EACCES' || code === 'ENOTEMPTY';
}

// Retry a synchronous file operation that may fail with a lock error on Windows.
export async function withRetry<T>(fn: () => T, retries = 8, baseDelay = 50): Promise<T> {
  let lastErr: any;
  for (let i = 0; i <= retries; i++) {
    try {
      return fn();
    } catch (e: any) {
      lastErr = e;
      if (!isLockError(e) || i === retries) throw e;
      await sleep(baseDelay * (i + 1));
    }
  }
  throw lastErr;
}

// Synchronous unlink that swallows "file not found" and retries on lock errors.
export async function safeUnlink(filePath: string): Promise<void> {
  if (!filePath) return;
  if (!fs.existsSync(filePath)) return;
  await withRetry(() => {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  });
}

// Synchronous rename with retry on lock errors.
export async function safeRename(src: string, dst: string): Promise<void> {
  await withRetry(() => {
    if (fs.existsSync(dst)) fs.unlinkSync(dst);
    fs.renameSync(src, dst);
  });
}

// Create a write stream, retrying the open on lock errors. Resolves once the file is open.
export function createWriteStreamSafe(filePath: string, options?: any): Promise<fs.WriteStream> {
  const dir = path.dirname(filePath);
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return new Promise((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void) => { if (!settled) { settled = true; fn(); } };
    const attempt = async (remaining: number) => {
      // Try to clear a stale file first.
      try {
        if (fs.existsSync(filePath)) await safeUnlink(filePath);
      } catch {}
      const stream = fs.createWriteStream(filePath, options);
      let opened = false;
      const onOpen = () => {
        if (opened) return;
        opened = true;
        stream.removeListener('error', onError);
        settle(() => resolve(stream));
      };
      const onError = (err: any) => {
        if (opened) return;
        try { stream.destroy(); } catch {}
        if (isLockError(err) && remaining > 0) {
          setTimeout(() => { attempt(remaining - 1); }, 100 * (9 - remaining));
        } else {
          settle(() => reject(err));
        }
      };
      stream.on('open', onOpen);
      stream.on('error', onError);
      // Safety timeout in case 'open' never fires.
      setTimeout(() => {
        if (!opened) {
          try { stream.destroy(); } catch {}
          if (remaining > 0) attempt(remaining - 1);
          else settle(() => reject(new Error('Timed out opening file for writing: ' + filePath)));
        }
      }, 10000);
    };
    attempt(8);
  });
}

// Write a buffer/text to a file with retry on lock errors.
export async function writeFileSafe(filePath: string, data: any, encoding?: BufferEncoding): Promise<void> {
  const dir = path.dirname(filePath);
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  await withRetry(() => {
    if (encoding) fs.writeFileSync(filePath, data, encoding);
    else fs.writeFileSync(filePath, data);
  });
}
