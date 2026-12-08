/**
 * The words of the export sheet, the saved views and a few other parts that load only when a reader opens them. They load
 * with those parts: nothing in the entry `./index` imports this file, so the first screen does not carry words it never shows.
 */
import { formatCount, joinList, plural, slug } from "./format";
import { type Segments, nameSegment, seg, textOf } from "./segments";
import { LOST } from "./words";

/** The remove button's name for a saved view, with the name a person gave the view marked. */
export const removeViewSegments = (name: string): Segments =>
  seg`Remove the saved view ${nameSegment(name, "saved-view")}`;

export const SHEET = Object.freeze({
  // The plain download: the list on screen, by the day it is made and, when the screen shows one province or
  // district, by that too.
  listFileName: (ruleLabel: string, day: string, where: string | null) =>
    `rise-png-list-${where ? `${slug(where)}-` : ""}${slug(ruleLabel)}-${day}.csv`,
  // What the plain download and the printout hold, the rows the sheet shows of them, and the line every copy of the
  // list starts with. The sheet opens over either tab, so it says "in the list", not "on screen"; `filtered` says
  // the find control holds something.
  listLede: (n: number, filtered: boolean) => {
    const which = filtered ? "the search leaves" : "in the list";
    return n === 0
      ? "No school in the list matches the search, so there is nothing to download or print. Clear the search to see every school."
      : n === 1
        ? `A spreadsheet or a printout of the one school ${which}, with the main reason it is where it is in the list.`
        : `A spreadsheet or a printout of the ${formatCount(n)} schools ${which}, in order, with the main reason for each.`;
  },
  // The plain sheet's main button, beside Print the list.
  downloadList: "Download the list",
  listFirstLine: "Its first line names the method, the date and the data version.",
  listMore: (n: number) => `And ${formatCount(n)} more in the file.`,
  printList: "Print the list",
  // The research team's file, the API's own: the plain sheet's second choice and the method sheet's download.
  researchFile: "Download the research file",
  forResearchers: "For researchers",
  researchNote: (k: number) =>
    `The research team's file of the first ${k} schools under this method, with every input, score and source fingerprint, so anyone can rebuild the list.`,
  researchNotByName: "It follows the province and district, but not the name search.",
  researchFailed: "The research file did not download.",
  loadingResearch: "Getting the research file",
  afterDownloadPlain: "Downloaded the list. Its first line names the method, the date and the data version.",
  // In the export sheet, when a remoteness filter is on screen: the API cannot cut the file by remoteness.
  fileNotByRemoteness:
    "The file follows the province filter but not the remoteness filter, so it can list schools you do not see here.",
  rulesInPack: "Rules the saved views use",
  sharedRecord: "Shared by every list in the saved views",
  fingerprints: (n: number) =>
    n === 1
      ? "1 source file. The downloaded file names it with its fingerprint."
      : `${n} source files. The downloaded file names each one with its fingerprint.`,
  downloadPack: "Download the saved views",
  copyRecord: "Copy the method record",
  saveView: "Save this view",
  viewName: "Name this view",
  viewOf: (i: number, n: number) => `Saved view ${i} of ${n}`,
  loadingTopList: "Loading the top list",
  downloadKindAria: "What to download",
  recordCopied: "Method record copied",
  linksCopied: "Links to the saved views copied",
  savedToast: (n: number) => `Saved as view ${n}`,
  // The saved views list: nothing in it (in the rail and in the export sheet's tab), and the way back to the four
  // that come with the screen. Restoring asks first only when it would drop a view a person saved.
  noViews: "There are no saved views yet. Give the screen a name and save it, and it will be listed here.",
  resetViews: "Restore the starting views",
  resetViewsConfirm: "Remove my views and restore the starting ones",
  keepViews: "Keep my views",
  viewsRestored: "Starting views restored",
  // Shown when the list holds the most a person can keep, beside the Save button that is then unavailable.
  viewsFull: (max: number) =>
    `The list holds ${max} saved views, the most you can keep. Remove a view first to save another.`,
  // Shown when a saved view names something the loaded data no longer has. The keys are the screen's own
  // (rule, compare, school, hover, prov, loc); they are said in plain words, with what the screen shows instead.
  // `placement` is the view's stored range placement: it needs nothing from the data, so when it is not the default
  // ("upper", the sensitivity order) the sentence says it still applies.
  viewPartMissing: (keys: readonly string[], placement?: string | null) => {
    const found = [...new Set(keys.map((k) => (k === "hover" ? "school" : k)))].map((k) => {
      const words = LOST[k];
      if (!words) throw new Error(`No words for a saved view's ${k}`);
      return words;
    });
    return `Part of this view could not be reopened: ${joinList(found.map((w) => w.missing))} ${plural(found.length, "is", "are")} no longer in the data, so the screen shows ${joinList(found.map((w) => w.instead))} instead${placement === "upper" ? ", and the order it saved for the schools that show a range still applies" : ""}.`;
  },
  removeView: (name: string) => textOf(removeViewSegments(name)),
  afterDownloadList: "Downloaded the research file. The method record is in the first lines of the file.",
  afterDownloadPack:
    "Downloaded the saved views for meetings. The method record is in the first lines of the file.",
  copyNotDone: "That did not copy. Select the text and copy it by hand.",
  copyAllLinks: "Copy all links",
  // The schools that show a range can lack different figures, so the key names none; each school's tooltip does.
  legendRangeHint: "A figure is missing",
  backToCirculated: (label: string) => `Back to ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
  fullComparison: "See the full comparison",
  notComputedGroup: (name: string, n: number) => `Not computed under ${name} (${n})`,
  listTitle: (n: number, name: string) => `Top list: the first ${n} under ${name}`,
  // The plain download's name: the list's length and the rule's plain label, with no rule letters.
  topListFileName: (n: number, ruleLabel: string) => `rise-png-top-${n}-${slug(ruleLabel)}.csv`,
  afterDownload: (what: string) => `Downloaded ${what}. The method record is in the first lines of the file.`,
  present: "Presentation mode",
  stopPresenting: "Leave presentation mode",
  presentationMode: "Presentation mode",
  stopPresentationMode: "Leave presentation mode",
  meetingScript: "Meeting script",
  emptyFiltered: "No school that can be put in order matches these filters.",
  // A comparison of two rules, and the top-list file the export sheet reads.
  loadingComparison: "Loading the comparison",
  tooltipMissing: (labels: string) => `Missing: ${labels}`,
  tipNotComputed: (shortName: string) => `Not computed for this school under ${shortName}`,
  showMe: "Show me on the screen",
  mapbarAria: "Guidance and map",
  // The map's keyboard route, a background that did not load, a list that did not refresh, and an ended session.
  mapKeyboard: "To choose a school with the keyboard, use the list.",
  basemapUnavailable: "The map's background did not load. The schools and the list still work.",
  // Said to a screen reader when Explain this screen starts and stops.
  liveOn: (n: number) =>
    `Explaining this screen. ${n} ${plural(n, "item", "items")} can be explained. Press Escape to leave.`,
  liveOff: "Stopped explaining.",
  // Headings and buttons of How this works, the saved views, the method sheet, and help and the glossary.
  howBack: "Back to the map",
  savedViews: "Saved views for meetings",
  shares: "How the rule adds up",
  others: "Everything else",
  inData: "In this data",
  inGlossary: "In the glossary",
  showOnMap: "Show on map",
  showWhere: "Show where",
  // The method details' list, card, key and choice of rule.
  amongAll124: "Among all schools that can be put in order",
  legendIncomplete: "Not in the list yet",
  otherRules: "Other rules",
  keyLabel: "Key",
});
