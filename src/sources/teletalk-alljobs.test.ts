import { expect, test } from 'vitest';
import { fetchTeletalkJobs } from '../../scripts/teletalk';

const job = { job_primary_id: 1, job_title: 'Driver', organization_id: 1, org_name: 'LGED', deadline_date: '2099-01-01T11:00:00.000Z' };
const api = (count: number) => async (url: string) =>
  Response.json({ count, govtJobs: url.includes('page=1&') ? [job] : [] });

test('accepts a capture matching the API total', async () => {
  expect(await fetchTeletalkJobs(api(1))).toHaveLength(1);
});

test('rejects partial and empty captures so they cannot replace saved data', async () => {
  await expect(fetchTeletalkJobs(api(2))).rejects.toThrow('1 of 2 positions');
  await expect(fetchTeletalkJobs(async () => Response.json({}))).rejects.toThrow('0 of an unknown number');
});
