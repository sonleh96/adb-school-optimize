/** The shape of the technical guide's text as its build writes it (guide.generated.ts). */
import type { StaticImageData } from "next/image";

/** A run of the guide's text as HTML, its equations as MathML, or one picture with its caption. */
export type GuideBlock =
  | { readonly kind: "html"; readonly html: string }
  | {
      readonly kind: "figure";
      readonly id: string;
      /** The words before the caption, such as "Figure 2:". */
      readonly label: string;
      readonly alt: string;
      readonly caption: string;
      readonly image: StaticImageData;
    };

export interface GuideChapter {
  readonly id: string;
  readonly number: string;
  readonly title: string;
  readonly sections: readonly { readonly id: string; readonly number: string; readonly title: string }[];
  readonly blocks: readonly GuideBlock[];
}

export interface GuideFacts {
  /** The guide's own date, as its first page gives it. */
  readonly date: string;
  /** The PDF's length and size. */
  readonly pages: number;
  readonly bytes: number;
  /** How many pieces of maths the text holds, in all and set on a line of their own. */
  readonly maths: number;
  readonly equations: number;
}
