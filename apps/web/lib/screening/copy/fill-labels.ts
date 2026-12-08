/**
 * The words of the ways in to the panel that completes or adds a school. They load with the map screen's own row of
 * links, before anyone asks for the panel, so they live apart from the panel's words (`your-schools.ts`).
 */
export const FILL_LABELS = Object.freeze({
  /** On the map, and the panel's own title. */
  open: "Add or complete a school",
  /** On the card of a record to verify whose missing details a reader may know. */
  record: "Fill in the missing details",
  /** In the head of the schools not in the list yet. */
  queue: "Fill one in yourself",
});
