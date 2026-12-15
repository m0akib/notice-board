/** Local refresh only. Save each successful source atomically, then assemble the site data. */
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { sources } from '../src/sources';
import { fixtureNotices } from '../src/sources/fixtures';
import { buildSavedDataset, compareNotices, readSourceData, saveSourceData } from '../src/lib/source-data';
import type { Dataset, FetchContext } from '../src/lib/types';

const ctx: FetchContext = {
  async get(url, init) {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, {
          ...init,
          signal: AbortSignal.timeout(20_000),
          headers: {
            'user-agent': 'Mozilla/5.0 (compatible; notice-board/0.1; +https://board.akibh.dev)',
            ...init?.headers,
          },
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response;
      } catch (error) {
        // Node's own message is only "fetch failed"; the cause says why.
        const { cause, message } = error as Error;
        if (attempt >= 3) throw new Error(`${url}: ${(cause as Error | undefined)?.message || message} (tried 3 times)`);
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
    }
  },
};

const savedAt = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' });

async function main() {
  if (process.argv.includes('--fixtures')) {
    // Preview fixtures never overwrite committed source files.
    const now = new Date().toISOString();
    const notices = fixtureNotices.map((notice) => ({
      ...notice,
      id: `${notice.sourceId}:${createHash('sha1').update(notice.url + notice.title).digest('hex').slice(0, 12)}`,
    }));
    const dataset: Dataset = {
      generatedAt: now,
      sources: sources.map((source) => ({
        id: source.id, ok: true, stale: false, fetchedAt: now,
        count: notices.filter((notice) => notice.sourceId === source.id).length,
      })),
      notices,
    };
    await mkdir('data', { recursive: true });
    await writeFile('data/notices.json', JSON.stringify(dataset, null, 2) + '\n');
    console.log(`wrote ${notices.length} fixture notices (saved source files unchanged)`);
    return;
  }

  const flag = process.argv.indexOf('--source');
  const sourceId = flag >= 0 ? process.argv[flag + 1] : undefined;
  if (flag >= 0 && !sourceId) throw new Error('--source requires a registered source ID');
  const selected = sourceId ? sources.filter((source) => source.id === sourceId) : sources;
  if (!selected.length) throw new Error(`Unknown source: ${sourceId}`);

  console.log(`Fetching ${selected.map((source) => source.name).join(' and ')}...\n`);
  const results = await Promise.allSettled(selected.map(async (source) => {
    const notices = await source.fetch(ctx);
    const previous = await readSourceData(source.id).catch(() => undefined);
    await saveSourceData(source.id, notices);
    return { count: notices.length, ...compareNotices(previous?.notices ?? [], notices) };
  }));

  let failed = 0;
  console.log();
  for (const [index, result] of results.entries()) {
    const { id, name } = selected[index];
    if (result.status === 'rejected') {
      failed++;
      const previous = await readSourceData(id).catch(() => undefined);
      console.error(`✗ ${name}: FAILED\n    Reason: ${result.reason?.message ?? result.reason}`);
      console.error(previous
        ? `    Kept the old data: ${previous.notices.length} notices saved ${savedAt(previous.fetchedAt)}`
        : '    No usable saved data for this source');
      continue;
    }
    const { count, added, removed, updated } = result.value;
    const changes = [
      added.length && `${added.length} new`,
      updated.length && `${updated.length} updated`,
      removed.length && `${removed.length} removed`,
    ].filter(Boolean).join(', ');
    console.log(`✓ ${name}: ${count} notices (${changes || 'no changes'})`);
    for (const [mark, list] of [['+', added], ['~', updated], ['-', removed]] as const) {
      for (const notice of list) console.log(`    ${mark} ${notice.title}`);
    }
  }

  const dataset = await buildSavedDataset(sources.map((source) => source.id));
  console.log(`\n✓ Built data/notices.json: ${dataset.notices.length} notices`);
  if (failed) {
    console.error(`✗ ${failed} of ${selected.length} sources failed; see the reason above, then run it again`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`✗ ${error.message ?? error}`);
  process.exitCode = 1;
});
