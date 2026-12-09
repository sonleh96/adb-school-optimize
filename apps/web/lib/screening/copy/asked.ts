/**
 * "Questions people ask", the first section of Help: the objections an official raises in a meeting, each answered
 * in three sentences or fewer that point to one place in the tool. Every answer restates what the app already says
 * elsewhere (the caveat, the records to verify, the public method page) and claims nothing more.
 *
 * One answer points to "Is this record wrong?" on the school card. "Why did a school move?" points to the first lines
 * of a download or a printout, which name the method, the date and the data version (docs/technical-guide, Table 13),
 * and has no way on of its own.
 */
import { STRINGS } from "./strings";

/** Where an answer sends the reader, beyond its words. */
export type AskedGo =
  { readonly kind: "how"; readonly label: string } | { readonly kind: "queue"; readonly label: string };

export interface Asked {
  readonly id: string;
  readonly question: string;
  readonly answer: readonly string[];
  readonly go?: AskedGo;
}

export const ASKED = Object.freeze({
  heading: "Questions people ask",
  questions: Object.freeze<readonly Asked[]>([
    {
      id: "low",
      question: "A school I know needs work sits low in the list. Is the list wrong?",
      answer: [
        "Not necessarily, because the list puts the records it was given in order, using fixed shares the research team chose and states openly.",
        "A school can sit low when its record says less than you know.",
        'If the record is wrong, open the school and choose "Is this record wrong?".',
      ],
    },
    {
      id: "money",
      question: "Does a high rank mean the school gets money?",
      answer: ["No.", ...STRINGS.caveatPlain.split(/(?<=\.) /)],
      go: { kind: "how", label: "Read how the list is made" },
    },
    {
      id: "not-yet",
      question: 'Why is a school "not in the list yet"?',
      answer: [
        "Its record has something to verify first, like a blank power source or 0 classrooms.",
        "Its entry shows what to verify.",
        "Not being in the list yet does not mean its need is low.",
      ],
      go: { kind: "queue", label: "Show the schools not in the list yet" },
    },
    {
      id: "moved",
      question: "Why did a school move?",
      answer: [
        "A school's rank can change when the records are updated or when the method changes.",
        "A downloaded or printed list names its method, its date and its data version in its first lines, so compare those with the screen.",
      ],
    },
  ]),
});
