import { IBM_Plex_Mono, Newsreader, Open_Sans } from "next/font/google";

// The workspace's three typefaces. The sign-in page loads the same ones, so the two screens read as one product.
// Open Sans sets the interface and is the one face preloaded: the first screen sets it at every width. It is one
// variable file, so every weight the pages use comes with it. Newsreader sets the product's name in every masthead,
// the method details and the guides' lead sentences; Plex Mono sets help's keyboard keys and the export sheet. A
// browser fetches each of those two only when text in it first shows, and swaps it in, so neither delays the first
// school.
const serif = Newsreader({ subsets: ["latin"], variable: "--font-screening-serif", preload: false });
const sans = Open_Sans({ subsets: ["latin"], variable: "--font-screening-sans" });
const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-screening-mono",
  preload: false,
});

/** Class names that define `--font-screening-serif`, `-sans` and `-mono` on the element that carries them. */
export const screeningFonts = `${serif.variable} ${sans.variable} ${mono.variable}`;

/**
 * The homepage and the public pages set their text in Open Sans, the same file the workspace preloads, so a reader who
 * goes on to the list already has it, and the product's name in Newsreader.
 */
export const homeFonts = `${sans.variable} ${serif.variable}`;
