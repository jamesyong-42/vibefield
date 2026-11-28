// smoke:godview's History rung (AR-8c), its renderer read and its verdict, held apart from smoke.ts so a test can
// read them over a page (item 263): ⌘3 shows rosetta's room on the cover's glass — mounted in History's slot as a
// HOST surface, holding either its columns or an honest state said in words, never a blank.
//
// *2026-11-08 (item 263; HG-2, the room behind glass):* before its past the room's consent slot holds only
// `HistoryConsentMarker`, a hidden span, and the card that says its state stands in the view's own layer over the
// frosted sample (HG-D1, `HistoryGlass.tsx`). So while the slot holds the marker, the honest state is the card's
// words. And the room is the view's OWN: the sample behind the glass is a second rosetta room, inert, with its own
// `.ah-frame` under a `.vf-history-room` of its own, so `.vf-history .ah-frame` would take it too.
//
// *2026-11-27 (track HR, HR-V3; HR-D9):* History has no gate. The glass stands while no session is listed and the
// service is live or awaited, never on the room's consent slot: the slot's marker is left only for an older daemon
// that still waits for consent, and stands nothing. So the rung reads the card whenever it stands, marker or not, and
// the first reading's hold that takes the card's place while it lasts (the room under it is not shown). The stub's
// sessions keep transcripts now, so History lists them: the room's projects are counted for the record and never
// judged by number.

/** The view's own room in History's cover, never the sample's behind the glass. */
export const HISTORY_ROOM = `document.querySelector('[data-cover-view="history"] .vf-history > .vf-history-room .ah-frame')`;

/** The card behind glass, which says the room's state while no session is listed (HR-D9). */
const HISTORY_CARD = `document.querySelector('[data-cover-view="history"] .vf-history > .vf-history-glass .vf-history-glass-card')`;

/** The first reading's hold, in the card's place behind the glass while it lasts. */
const HISTORY_HOLD = `document.querySelector('[data-cover-view="history"] .vf-history > .vf-history-glass .vf-history-glass-hold')`;

/** What the rung reads of the room: its surface, its columns, its projects (counted, never judged), its words, and
 * the glass's words while it stands: the card's (null when no card stands) and the hold's (null when none); "no room"
 * before the room stands. */
export const HISTORY_FACE = `(() => {
  const room = ${HISTORY_ROOM};
  if (!room) return "no room";
  const said = (at) => (at?.textContent ?? "").replace(/\\s+/g, " ").trim().slice(0, 240);
  const card = ${HISTORY_CARD};
  const hold = ${HISTORY_HOLD};
  return JSON.stringify({
    surface: room.getAttribute("data-ah-surface"),
    columns: room.querySelector(".ah-cols") !== null,
    projects: room.querySelectorAll(".ah-project-list-item").length,
    words: said(room),
    card: card ? said(card) : null,
    hold: hold ? said(hold) : null,
  });
})()`;

/** The face the rung reads, as `HISTORY_FACE` writes it. */
export interface HistoryFace {
  surface: string | null;
  columns: boolean;
  projects: number;
  words: string;
  /** the glass card's words while it stands (no session listed, HR-D9), else null */
  card: string | null;
  /** the first reading's hold's words while it stands in the card's place, else null */
  hold?: string | null;
}

/** The rung's verdict: a HOST surface holding its columns or an honest state said in words — its own, the card's
 * while no session is listed, or the hold's while the first reading lasts — never a blank. */
export function historyFaceShows(answer: string): boolean {
  if (answer === "no room") return false;
  const face = JSON.parse(answer) as HistoryFace;
  return (
    face.surface === "host" &&
    (face.columns ||
      face.words.length > 0 ||
      (face.card ?? "").length > 0 ||
      (face.hold ?? "").length > 0)
  );
}
