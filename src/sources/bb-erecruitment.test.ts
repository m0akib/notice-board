import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { BangladeshBankBlockedError, BB_PAGES, fetchBangladeshBankJobs } from '../../scripts/bb-erecruitment';

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}.html`, import.meta.url), 'utf8');
const bb = fixture('bb-career');
const bscs = fixture('bb-bscs');
const rejected = fixture('bb-rejected');

test('parses both recorded tables, including dates after unclosed download anchors', async () => {
  const notices = await fetchBangladeshBankJobs(async (url) =>
    new Response(url === BB_PAGES[0].url ? bb : bscs),
  );
  expect(notices).toHaveLength(19);
  expect(notices.every((notice) => notice.publishedAt && notice.deadline)).toBe(true);
  expect(notices.find((notice) => notice.title.includes('Job ID-26102'))).toMatchObject({
    title: 'Download Admit Card for the post of Officer (General) (Job ID-26102) of 07 Banks and 2 FIs',
    publishedAt: '2026-10-26',
    deadline: '2026-10-29',
    category: 'exam',
    url: 'https://erecruitment.bb.org.bd/career/20261026_bscs_346_1793006823.pdf',
  });
  expect(notices.some((notice) => notice.title.includes('Site Map') || notice.title === '[download]')).toBe(false);
});

test.each([
  ['Job Circular', 'Circular for the post of Assistant Director of Bangladesh Bank.', 'job'],
  ['', 'Assistant Director', 'job'],
  ['MCQ', 'Schedule of MCQ Test and Exam Content', 'exam'],
  ['Admit Card', 'Download Admit Card for the post of Officer (Cash)', 'exam'],
  ['Others', 'Content and marks distribution of preliminary and written test', 'exam'],
  ['Written Exam', 'Circular regarding Preliminary Test Result and Schedule of Written Exam', 'exam'],
  ['VIVA', 'List of primarily selected candidates For Viva Voce & Schedule of Viva Voce', 'viva'],
  ['Written Exam', 'Circular regarding Written Result and Schedule of Viva Voce', 'viva'],
  ['', 'Schedule of Viva Voce', 'viva'],
  ['Selected Candidate', 'List of primarily selected candidates for the post of Officer (G)', 'result'],
  ['Others', 'Regarding Candidates Adopting Unfair Means in the Written Examination', 'other'],
  ['Offer Letter', 'Circular regarding issuance of offer letter for the post of Assistant Director', 'other'],
  ['Others', 'Notice for applicants', 'other'],
])('category for "%s" / "%s" is %s', async (circularFor, title, category) => {
  const html = `<table><tr><th>Job Id</th><th>Circular For</th><th>Circular Title</th><th>View Details</th><th>Publish Date</th><th>Close Date</th></tr>
    <tr><td>1</td><td>${circularFor}</td><td>${title}</td><td><a href="a.pdf">Download PDF</a></td><td>14/12/2026</td><td>14/01/2027</td></tr></table>`;
  const [notice] = await fetchBangladeshBankJobs(async () => new Response(html));
  expect(notice).toMatchObject({ category, publishedAt: '2026-12-14', deadline: '2027-01-14' });
});

test('recognizes the HTTP 200 Request Rejected response captured on GitHub', async () => {
  await expect(fetchBangladeshBankJobs(async () => new Response(rejected)))
    .rejects.toBeInstanceOf(BangladeshBankBlockedError);
});

test('rejects a partial capture so it cannot erase the other board from saved data', async () => {
  await expect(fetchBangladeshBankJobs(async (url) =>
    new Response(url === BB_PAGES[0].url ? bb : rejected),
  )).rejects.toBeInstanceOf(BangladeshBankBlockedError);
});

test('missing date fields cannot replace a complete saved BB capture', async () => {
  const missingDates = bscs.replace(/26\/10\/2026/g, 'unknown');
  await expect(fetchBangladeshBankJobs(async (url) =>
    new Response(url === BB_PAGES[0].url ? bb : missingDates),
  )).rejects.toThrow('missing publish dates or close dates');
});

test('a changed page is a parser failure rather than a known network block', async () => {
  try {
    await fetchBangladeshBankJobs(async () => new Response('<title>Career Opportunity</title><p>Changed layout</p>'));
    expect.fail('expected the parser to reject the missing table');
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(BangladeshBankBlockedError);
    expect((error as Error).message).toContain('no circular table');
  }
});
