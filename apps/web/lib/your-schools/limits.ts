/**
 * The most each box takes. The API's model and the table keep the same numbers, and one test holds the three together
 * (services/api/tests/test_submissions.py). Lengths count characters, not the UTF-16 units JavaScript's own length
 * counts: an emoji, or a letter outside the first plane, is one.
 */
export const LIMITS = {
  // No school has ten thousand of anything, so a longer number is a slip of the finger.
  count: 9999,
  // A new school's name, province and district.
  school: 120,
  // Who is sending. 254 is the longest address email itself allows.
  name: 100,
  email: 254,
  organisation: 120,
} as const;

/** How many characters a text has, as Python and Postgres count them. */
export const charactersIn = (text: string): number => [...text].length;
