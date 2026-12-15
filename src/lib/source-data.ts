import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Dataset, Notice, SavedSourceData } from './types';

const categories = new Set(['job', 'exam', 'viva', 'result', 'other']);
const defaultDirectory = 'data/sources';
type SourceNotice = Omit<Notice, 'id' | 'sourceId'>;

function sourcePath(sourceId: string, directory: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(sourceId)) throw new Error(`Invalid source ID: ${sourceId}`);
  return join(directory, `${sourceId}.json`);
}

function validDay(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

/** Validate before replacing saved data or using edited files in a deployment. */
export function validateSourceData(value: unknown, sourceId: string): SavedSourceData {
  if (!value || typeof value !== 'object') throw new Error(`${sourceId}: invalid saved data`);
  const data = value as Record<string, unknown>;
  if (data.schemaVersion !== 1 || data.sourceId !== sourceId ||
      typeof data.fetchedAt !== 'string' || !Number.isFinite(Date.parse(data.fetchedAt)) ||
      !Array.isArray(data.notices)) {
    throw new Error(`${sourceId}: expected schemaVersion 1, matching sourceId, fetchedAt, and notices`);
  }
  for (const [index, notice] of data.notices.entries()) {
    if (!notice || typeof notice !== 'object') throw new Error(`${sourceId}: invalid notice ${index}`);
    const n = notice as Record<string, unknown>;
    let url: URL;
    try {
      url = new URL(String(n.url));
    } catch {
      throw new Error(`${sourceId}: invalid URL in notice ${index}`);
    }
    if (typeof n.title !== 'string' || !n.title.trim() ||
        !['http:', 'https:'].includes(url.protocol) || !categories.has(String(n.category)) ||
        (n.organization !== undefined && typeof n.organization !== 'string') ||
        (n.jobTitles !== undefined && (!Array.isArray(n.jobTitles) || n.jobTitles.some((t) => typeof t !== 'string'))) ||
        (n.publishedAt !== undefined && !validDay(n.publishedAt)) ||
        (n.deadline !== undefined && !validDay(n.deadline)) ||
        ['positions', 'vacancies'].some((field) => n[field] !== undefined &&
          (typeof n[field] !== 'number' || !Number.isSafeInteger(n[field]) || (n[field] as number) < 0))) {
      throw new Error(`${sourceId}: invalid fields in notice ${index}`);
    }
  }
  return value as SavedSourceData;
}

async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2) + '\n');
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

export async function saveSourceData(
  sourceId: string,
  notices: SourceNotice[],
  options: { directory?: string; fetchedAt?: string } = {},
): Promise<SavedSourceData> {
  const data = validateSourceData({
    schemaVersion: 1,
    sourceId,
    fetchedAt: options.fetchedAt ?? new Date().toISOString(),
    notices,
  }, sourceId);
  await writeJsonAtomic(sourcePath(sourceId, options.directory ?? defaultDirectory), data);
  return data;
}

export async function readSourceData(sourceId: string, directory = defaultDirectory): Promise<SavedSourceData> {
  const file = sourcePath(sourceId, directory);
  try {
    return validateSourceData(JSON.parse(await readFile(file, 'utf8')), sourceId);
  } catch (error) {
    throw new Error(`Cannot use ${file}: ${(error as Error).message}. Refresh locally with npm run fetch before committing.`);
  }
}

/**
 * Link + title identify a notice. Circulars sharing both are told apart by
 * deadline; the earliest keeps the plain key so existing IDs don't change.
 */
function noticeKeys(notices: SourceNotice[]): string[] {
  const earliest = new Map<string, string>();
  for (const { url, title, deadline = '' } of notices) {
    const known = earliest.get(url + title);
    if (known === undefined || deadline < known) earliest.set(url + title, deadline);
  }
  return notices.map(({ url, title, deadline = '' }) =>
    url + title + (deadline === earliest.get(url + title) ? '' : deadline));
}

/** What a refresh changed. */
export function compareNotices(before: SourceNotice[], after: SourceNotice[]) {
  const beforeKeys = noticeKeys(before);
  const afterKeys = noticeKeys(after);
  const old = new Map(before.map((notice, i) => [beforeKeys[i], notice]));
  const current = new Set(afterKeys);
  return {
    added: after.filter((_, i) => !old.has(afterKeys[i])),
    removed: before.filter((_, i) => !current.has(beforeKeys[i])),
    updated: after.filter((notice, i) => old.has(afterKeys[i]) && JSON.stringify(old.get(afterKeys[i])) !== JSON.stringify(notice)),
  };
}

/** Assemble only committed local files. This function never makes network requests. */
export async function buildSavedDataset(
  sourceIds: string[],
  options: { directory?: string; outputFile?: string } = {},
): Promise<Dataset> {
  if (!sourceIds.length) throw new Error('No sources configured');
  const saved = await Promise.all(sourceIds.map((id) => readSourceData(id, options.directory)));
  const dataset: Dataset = {
    generatedAt: new Date(Math.max(...saved.map((data) => Date.parse(data.fetchedAt)))).toISOString(),
    sources: saved.map((data) => ({
      id: data.sourceId, ok: true, stale: false, count: data.notices.length, fetchedAt: data.fetchedAt,
    })),
    notices: saved.flatMap((data) => {
      const keys = noticeKeys(data.notices);
      return data.notices.map((notice, i) => ({
        ...notice,
        sourceId: data.sourceId,
        id: `${data.sourceId}:${createHash('sha1').update(keys[i]).digest('hex').slice(0, 12)}`,
      }));
    }),
  };
  dataset.notices.sort((a, b) =>
    (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '') || a.id.localeCompare(b.id),
  );
  await writeJsonAtomic(options.outputFile ?? 'data/notices.json', dataset);
  return dataset;
}
