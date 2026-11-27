// THE WAY TO SETTINGS → HISTORY (track HR, HR-V3 and HR-V4, 2026-11-27; DESIGN.md §8 "The moments" — History keeps
// what you run, its History Settings…; "Settings → History"; the status line's unseen conversation, its Bring in…).
// A surface outside the frame's chrome (History's head row, Godview's notice) asks for the page through this door,
// and names the agent it is about when it has one: the page then stands that agent's block in view. The frame's chrome
// answers (`onHistorySettingsAsked`) by opening Settings on History, as the import sign's History Settings… does. The
// module holds no React and imports nothing, so any chunk may ask.

/** What an ask names: the agent (its catalog id) whose block the page brings into view, or none. */
export interface HistorySettingsFocus {
  readonly agent: string | null;
}

const listeners = new Set<() => void>();
let focus: HistorySettingsFocus | null = null;

/** Whether anything opens the page when asked: a surface draws its act only while this holds, never a press that
 * does nothing. */
export function historySettingsReachable(): boolean {
  return listeners.size > 0;
}

/** Ask for Settings → History, about one agent or none. */
export function openHistorySettings(agent: string | null = null): void {
  focus = { agent };
  for (const listener of [...listeners]) listener();
}

/** The frame's chrome: told when Settings → History is asked for. */
export function onHistorySettingsAsked(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The page, as it opens: the agent the last ask named, once (a second read is null). */
export function takeHistorySettingsFocus(): HistorySettingsFocus | null {
  const taken = focus;
  focus = null;
  return taken;
}
