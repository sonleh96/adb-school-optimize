/**
 * The words of the row at the head of the list: the way back to the homepage, and the guides turned on or off. The
 * row loads in its own chunk after the first screen, so its words live apart from the layout's, which load up front.
 * The link to the charts page keeps the layout's own name for it (`LAYOUT.explore`).
 */
export const WORKSPACE_NAV = Object.freeze({
  label: "Pages and guides",
  home: "Home",
  // Short enough that the row's three fit on one line in the narrowest list column.
  showGuides: "Show guides",
  hideGuides: "Hide guides",
});
