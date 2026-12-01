/**
 * Sentences in paragraphs of up to three, so a reader meets short blocks; a source line stands on its own. The
 * tool's How this works page and the public method page both lay out `HOW_IT_WORKS` this way.
 */
const SOURCE = /^Source:/;

export function paragraphs(sentences: readonly string[]): string[] {
  const out: string[] = [];
  let run: string[] = [];
  for (const sentence of sentences) {
    if (SOURCE.test(sentence)) {
      if (run.length) out.push(run.join(" "));
      out.push(sentence);
      run = [];
      continue;
    }
    run.push(sentence);
    if (run.length === 3) {
      out.push(run.join(" "));
      run = [];
    }
  }
  if (run.length) out.push(run.join(" "));
  return out;
}
