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

// Code points in hexadecimal, written the same way in the API's model (services/api/app/models/submissions.py). The table
// keeps them too, and the same test holds the three together.
/**
 * Refused in a text: control characters, the line and paragraph separators, half characters, and the 12 characters that
 * change the direction of the text around them, which can make a name read as another.
 */
const REFUSED = "0000-001F 007F-009F 061C 200E-200F 2028-202E 2066-2069 D800-DFFF";
/**
 * Those that show nothing: spaces, what Unicode says to ignore when drawing, and the blank braille cell. A text needs one
 * character that is not among them. The joiners are, so a name may hold them, as some scripts need.
 */
const UNSEEN =
  "0000-0020 007F-00A0 00AD 034F 061C 115F-1160 1680 17B4-17B5 180B-180F 2000-200F 2028-202F 205F-206F 2800 3000 " +
  "3164 FE00-FE0F FEFF FFA0 FFF0-FFFB 1BCA0-1BCA3 1D173-1D17A E0000-E0FFF";

const points = (ranges: string) => ranges.replace(/[0-9A-F]+/g, "\\u{$&}").replaceAll(" ", "");
const REFUSED_CHARACTER = new RegExp(`[${points(REFUSED)}]`, "u");
const VISIBLE_CHARACTER = new RegExp(`[^${points(UNSEEN)}]`, "u");

export const holdsRefused = (text: string): boolean => REFUSED_CHARACTER.test(text);
export const showsNothing = (text: string): boolean => !VISIBLE_CHARACTER.test(text);
