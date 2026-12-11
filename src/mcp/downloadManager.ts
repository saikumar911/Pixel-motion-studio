import crypto from 'node:crypto';

export interface ExportDownloadRecord {
  id: string;
  tokenHash: Buffer;
  filename: string;
  contentType: string;
  data: Buffer;
  isProjectJson: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface RegisteredDownload {
  id: string;
  token: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  expiresAt: number;
  downloadUrl: string;
  openInStudioUrl?: string;
}

const DEFAULT_TTL_MS = 30 * 60 * 1000;
const MAX_RECORDS = 150;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;

function hashSecret(token: string): Buffer {
  return crypto.createHash('sha256').update(token, 'utf8').digest();
}

export function sanitizeDownloadFilename(raw: string, fallback = 'pixelmotion_asset'): string {
  const base = raw
    .replace(/[/\\]+/g, '_')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 96);
  return base || fallback;
}

export class DownloadManager {
  private readonly records = new Map<string, ExportDownloadRecord>();

  private pruneExpired(): void {
    const now = Date.now();
    for (const [id, rec] of this.records.entries()) {
      if (rec.expiresAt <= now) {
        this.records.delete(id);
      }
    }
  }

  private enforceLimits(incomingBytes: number): void {
    this.pruneExpired();
    let totalBytes = 0;
    for (const rec of this.records.values()) {
      totalBytes += rec.data.byteLength;
    }

    while (this.records.size >= MAX_RECORDS || totalBytes + incomingBytes > MAX_TOTAL_BYTES) {
      const oldestKey = this.records.keys().next().value;
      if (!oldestKey) break;
      const removed = this.records.get(oldestKey);
      if (removed) totalBytes -= removed.data.byteLength;
      this.records.delete(oldestKey);
    }
  }

  public registerDownload(params: {
    filename: string;
    contentType: string;
    data: Buffer;
    isProjectJson: boolean;
    baseOrigin: string;
    ttlMs?: number;
  }): RegisteredDownload {
    const safeFilename = sanitizeDownloadFilename(params.filename);
    this.enforceLimits(params.data.byteLength);

    const id = `dl_${crypto.randomBytes(8).toString('hex')}`;
    const token = crypto.randomBytes(20).toString('hex');
    const now = Date.now();
    const expiresAt = now + (params.ttlMs ?? DEFAULT_TTL_MS);

    this.records.set(id, {
      id,
      tokenHash: hashSecret(token),
      filename: safeFilename,
      contentType: params.contentType,
      data: params.data,
      isProjectJson: params.isProjectJson,
      createdAt: now,
      expiresAt,
    });

    const origin = params.baseOrigin.replace(/\/+$/, '');
    const downloadUrl = `${origin}/api/mcp/downloads/${encodeURIComponent(id)}/${encodeURIComponent(
      safeFilename
    )}?token=${encodeURIComponent(token)}`;

    const openInStudioUrl = params.isProjectJson
      ? `${origin}/?mcpImport=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`
      : undefined;

    return {
      id,
      token,
      filename: safeFilename,
      contentType: params.contentType,
      sizeBytes: params.data.byteLength,
      expiresAt,
      downloadUrl,
      openInStudioUrl,
    };
  }

  public getDownload(id: string, token: string | null | undefined): ExportDownloadRecord | null {
    if (!id || !token || typeof token !== 'string') return null;
    this.pruneExpired();
    const record = this.records.get(id);
    if (!record) return null;
    const providedHash = hashSecret(token.trim());
    if (providedHash.length !== record.tokenHash.length) return null;
    if (!crypto.timingSafeEqual(providedHash, record.tokenHash)) return null;
    return record;
  }
}
