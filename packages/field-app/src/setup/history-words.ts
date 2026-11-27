// The History pane's words (track AO, AO-3; DESIGN.md §8 "The Setup Assistant's
// agent chapter" — History; §9 "The agents' words"). Apart from the pane's
// code, so the Setup Assistant can say them while the pane itself loads.
//
// HR-V3 (2026-11-26; HR-D1, HR-D8, HR-D22, HR-D23, HR-D24, HR-D31): the pane chooses with ticks and says its third
// sentence; with nothing ticked its primary reads "Continue"; the offer of earlier sessions names every agent at once
// at History's head; the update row says once that History keeps what you run; and the two kinds of an agent's
// history are named (DESIGN.md §8 "The moments", "Settings → History").

/** "A", "A and B", "A, B and C": agents named as a list (Q33, ruled at its lean). */
export function listWords(labels: readonly string[]): string {
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

export const HISTORY_WORDS = {
  eyebrow: "History",
  title: "Bring in your past sessions.",
  voice: "Find your agents' past conversations on this Mac and pick up where you left off.",
  bringIn: "Bring in history",
  /** HR-D22 — with nothing ticked (recorded as no): there is no setup without History any more */
  continueOn: "Continue",
  notNow: "Not now",
  /** W3 — where the question went */
  later: "Bring it in anytime from History.",
  looking: "Looking for past sessions…",
  unavailable: "History isn't available right now. You can bring sessions in later from History.",
  /** HG-2 (DESIGN.md §9) — inside History its later is no later at all: the first sentence alone, as Settings says it */
  unavailableHere: "History isn't available right now.",
  /** HG-D6 — the act, named while its press runs (§7's running press) */
  bringingIn: "Bringing in…",
  /** DESIGN.md §9, IS-282-1 — a Bring in history that failed: the act alone. The button beside it tries again; what
   * failed goes to the log, never the page */
  couldnt: "Couldn't bring in your history.",
  /** HG-D4 — under the act, while the room behind the card is the sample */
  sample: "The room behind this card is a sample. Yours takes its place.",
  /** HG-D4, with nothing to bring in: there is no "yours" to take its place yet */
  sampleShort: "The room behind this card is a sample.",
  /** HG-2 — a census with nothing to bring in, never a dead end */
  emptyTitle: "Your history starts here.",
  emptyVoice:
    "When you work with an agent on this Mac, its sessions appear here, by project, ready to pick up again.",
  lookAgain: "Look again",
  privacy: "Your history stays on your devices. Nothing is uploaded.",
  /** HR-D22 — the third sentence under the rows */
  kept: "What you run in VibeField is kept in History either way.",
  /** HR-D22 — a row's tick, named by what it chooses */
  tick: (label: string) => `Bring in ${label}'s history`,
  /** HR-D23 — the offer's lead sentence, every waiting agent at once */
  offerTitle: (labels: readonly string[]) =>
    `${listWords(labels)} ${labels.length === 1 ? "has" : "have"} earlier sessions on this Mac.`,
  /** HR-D23 — the offer's facts: their sizes together, as the census counts them; with one agent, when it was last
   * used (`history-offer.ts` says the size and the day) */
  offerFacts: (size: string, lastUsed: string | null) =>
    lastUsed === null
      ? `${size} from outside VibeField.`
      : `${size} from outside VibeField, last used ${lastUsed}.`,
  bringThemIn: "Bring them in",
  /** HR-D31 — the update row, once */
  updateTitle: "History now keeps what you run in VibeField.",
  updateVoice: "Sessions from outside VibeField still wait until you bring them in.",
  ok: "OK",
  historySettings: "History Settings…",
  /** HR-D24 — the two kinds of an agent's history */
  ranHere: "Ran in VibeField",
  outside: "From outside VibeField",
  outsideNotIn: "From outside VibeField, not brought in",
  /** HR-D8 — one agent's one act */
  bringInOne: "Bring in",
} as const;

/** The face of the pane's look on the Setup Assistant's glass (FG-4b): the hold
 * while the pane's code arrives and the census's own look are one load, so the
 * frame carries the one into the other without a fade. */
export const HISTORY_LOOKING_FACE = "history:looking";
