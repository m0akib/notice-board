import { expect, test } from 'vitest';
import { fetchTeletalkJobs } from '../../scripts/teletalk';

const job = { job_primary_id: 1, job_title: 'Driver', organization_id: 1, org_name: 'LGED', deadline_date: '2099-01-01T11:00:00.000Z' };
const api = (count: number) => async (url: string) =>
  Response.json({ count, govtJobs: url.includes('page=1&') ? [job] : [] });

test('accepts a capture matching the API total', async () => {
  expect(await fetchTeletalkJobs(api(1))).toHaveLength(1);
});

test('splits circulars by deadline and skips invalid links', async () => {
  const jobs = [
    { ...job, application_site_url: '14.31.00000.207' },
    { ...job, application_site_url: 'https://lged.teletalk.com.bd/' },
    { ...job, deadline_date: '2099-02-01T11:00:00.000Z', application_site_url: '14.31.00000.207' },
  ];
  const notices = await fetchTeletalkJobs(async (url) =>
    Response.json({ count: 3, govtJobs: url.includes('page=1&') ? jobs : [] }));
  expect(notices.map(({ url, deadline, positions }) => [url, deadline, positions])).toEqual([
    ['https://lged.teletalk.com.bd/', '2099-01-01', 2],
    ['https://alljobs.teletalk.com.bd/jobs/government', '2099-02-01', 1],
  ]);
});

test('rejects partial and empty captures so they cannot replace saved data', async () => {
  await expect(fetchTeletalkJobs(api(2))).rejects.toThrow('1 of 2 positions');
  await expect(fetchTeletalkJobs(async () => Response.json({}))).rejects.toThrow('0 of an unknown number');
});
