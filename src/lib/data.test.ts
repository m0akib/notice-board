import { expect, test } from 'vitest';
import { daysLeft, noticeFields, titleField } from './data';

test('daysLeft', () => {
  const today = new Date('2026-10-23T00:00:00Z');
  expect(daysLeft('2026-10-30', today)).toBe(7);
  expect(daysLeft('2026-10-20', today)).toBeLessThan(0);
  expect(daysLeft(undefined, today)).toBeUndefined();
  // closes at midnight in Bangladesh (18:00 UTC)
  expect(daysLeft('2026-12-14', new Date('2026-12-14T17:59:00Z'))).toBe(0);
  expect(daysLeft('2026-12-14', new Date('2026-12-14T18:00:00Z'))).toBe(-1);
});

test('titleField', () => {
  expect(titleField('Assistant Director (ICT), Bangladesh Bank')).toBe('cse');
  expect(titleField('Assistant Programmer')).toBe('cse');
  expect(titleField('Maintenance Engineer (Grade-6)')).toBe('cse');
  expect(titleField('Head of IT')).toBe('cse');
  expect(titleField('Make it count')).toBe('others');
  expect(titleField('Sub-Assistant Engineer (Electrical)')).toBe('eee');
  expect(titleField('Assistant Engineer (Civil)')).toBe('civil');
  expect(titleField('Civil Surgeon Office Rajshahi')).toBe('others');
  expect(titleField('Assistant Director (Eng-Mechanical)')).toBe('mechanical');
  expect(titleField('Office Assistant cum Computer Typist')).toBe('others');
});

test('noticeFields prefers job titles over the notice title', () => {
  expect(noticeFields({ title: 'Civil Surgeon Office', jobTitles: ['Assistant Programmer', 'Driver', 'Driver'] })).toEqual(['cse', 'others']);
  expect(noticeFields({ title: 'Viva for Assistant Engineer (Civil)' })).toEqual(['civil']);
});
