import { BROWSER_PROFILE_NAME_MAX, type SettingsGetResult } from "@vibefield/contracts";
import { UiSwitch, UnavailableState, uiFieldClass } from "@vibefield/design-kit";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type PageAct,
  type PageAsk,
  type PageList,
  type PageServedRow,
  type PageSetting,
  type PageSettings,
  servedRowLive,
  settingAct,
  settingDraft,
  settingToSend,
} from "./plugins-model";
import type { PluginsPort } from "./plugins-port";
import type {
  ActDoor,
  ListDoor,
  RowDoors,
  RowEdit,
  RowItem,
  RowNotice,
  RowOutcome,
  RowRead,
} from "./plugins-rows";
import { REMOVE_WORDS, ROW_WORDS, SETTINGS_WORDS } from "./plugins-words";

// A PLUGIN'S SETTINGS ON ITS PAGE (MK-4c2b; DESIGN.md §8 "Its settings", as corrected for James's
// MK-O6 pick): every plugin's settings but a held one's (N18), each a row with its own control,
// over the port's three requests — `storage.settings.get`, `.set` and `.reset`, the ones Settings
// → Plugins sent, with the same parameters. MK-4c2c (asked for 2026-11-14: the way back on
// the plugin's page): a kept setting has Back to default, one press; a kept
// secret has Remove the saved secret…, which asks first, in place, in RemoveQuestion.tsx's pattern
// (MK-4f; §8 "The destructive uninstall affordance"): its consequence line, Cancel leading and
// holding the keyboard, Remove trailing in the danger ink, so one press is never irreversible. The
// page learns only whether a secret is kept, before and after. No Undo or Redo: undoing a synced
// change stays in Settings. Each row reads its setting as the page opens (or once fieldd answers,
// when it isn't answering then) and after its own change; nothing re-reads on its own (S1). A
// control takes no input while the plugin is off, while its request is out, or while fieldd isn't
// answering. A refusal is said in §9's words under the setting, never the error's own text; a
// secret typed and refused stays in its masked field, and fieldd never sends a window what is kept.
// A setting fieldd refuses to read says so under it in §9's words and takes no input (Unread): a
// failed read sets no `readFor`, so it is read again at the page's next opening or once fieldd
// answers after being away, and nothing retries it on its own. Since N18 Settings → Plugins shows
// no form: every plugin's settings are on its page here.
// BP-S6 (2026-11-27; §8 "Two more kinds of row", BP-D21 A): after the values, the rows that keep no
// value, each drawn through its door (`plugins-rows.ts`, resolved by its server alone — the page
// never asks which plugin it draws), and not drawn where nothing here serves it. A LIST: its title
// and line, its items ringed, each with its badge or its name, the line under it and its acts at its
// end in the quiet button (one that takes its item off the list in the danger ink), and under them
// the list's own act, which asks for a Name and says its confirm; a press on a badge whose item is
// its own to change opens its name and its lights, with Done. An ACT: its title and line, and its
// act at the row's end on the ready fill. Every act asks first, in place, in the secret's pattern:
// its line, Cancel leading and holding the keyboard, the act trailing, in the danger ink when it
// destroys; Cancel sends nothing, and a second press while one is out sends nothing. Under way the
// row takes no press and nothing spins; its outcome is said under it in its server's words (§9),
// a refusal in the attention ink, until its next press. A list is read as the page opens, after its
// own change and when its server says it changed, and not while fieldd isn't answering; one that
// can't be read says so in the form's words and offers nothing. Off and away, nothing takes a
// press. A host's honest state for a power the rows are served by stands over the rows (BP-1c).

interface RowProps {
  id: string;
  setting: PageSetting;
  port: PluginsPort;
  live: boolean;
  away: boolean;
}

function SettingRow({ id, setting: given, port, live, away }: RowProps): ReactElement {
  // The page is drawn afresh from each registry snapshot, so the setting arrives as a new object
  // each time; the row keeps one per declared shape, so a snapshot that changes nothing of it
  // never reads it again (S1).
  const shape = JSON.stringify(given);
  const setting = useMemo(() => JSON.parse(shape) as PageSetting, [shape]);
  const [got, setGot] = useState<SettingsGetResult | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  const [unread, setUnread] = useState(false);
  const [reads, setReads] = useState(0);
  // MK-4c2c: the saved secret's removal, asked in place
  const [asking, setAsking] = useState(false);
  // a second press before React renders still sends nothing
  const busyRef = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  // the change whose read has landed (-1: none yet), so fieldd answering again after being away
  // reads nothing anew
  const readFor = useRef(-1);

  // the read: as the row opens, or once fieldd answers, and after its own change (never while it
  // is away)
  useEffect(() => {
    if (away || readFor.current === reads) return;
    let current = true;
    port.settingsGet(id, setting.key).then(
      (answer) => {
        if (!current) return;
        readFor.current = reads;
        setUnread(false);
        setGot(answer);
        setDraft(settingDraft(setting, answer));
      },
      () => {
        if (current) setUnread(true);
      },
    );
    return () => {
      current = false;
    };
  }, [port, id, setting, away, reads]);

  // one change at a time, a set or a way back: under way it takes no input, refused it says so, and
  // after it the row reads its setting again
  const change = useCallback(
    (request: () => Promise<void>) => {
      // nothing is sent while a read is refused, even over a value an earlier read showed (Unread)
      if (busyRef.current || !live || away || unread) return;
      busyRef.current = true;
      setBusy(true);
      setRefused(false);
      request()
        .then(
          () => setReads((n) => n + 1),
          () => setRefused(true),
        )
        .finally(() => {
          busyRef.current = false;
          setBusy(false);
        });
    },
    [live, away, unread],
  );

  const send = useCallback(
    (value: unknown) => change(() => port.settingsSet(id, setting.key, value)),
    [change, port, id, setting.key],
  );

  // MK-4c2c: back to its default, or a kept secret deleted: fieldd's one door for both
  const reset = useCallback(() => {
    setAsking(false);
    change(() => port.settingsReset(id, setting.key));
  }, [change, port, id, setting.key]);

  // the question holds the keyboard on its Cancel as it stands (RemoveQuestion's pattern)
  useLayoutEffect(() => {
    if (asking) cancel.current?.focus({ preventScroll: true });
  }, [asking]);

  const sendDraft = useCallback(() => {
    if (got === null) return;
    const out = settingToSend(setting, draft, got);
    if (out !== null) send(out.value);
  }, [got, setting, draft, send]);

  // a refused read takes the control's input away, whatever an earlier read still shows (§8 Unread)
  const still = !live || away || busy || got === null || unread;
  const act = got === null ? null : settingAct(setting, got);
  let control: ReactElement;
  if (setting.kind === "switch") {
    control = (
      <UiSwitch
        checked={draft === "true"}
        disabled={still}
        label={setting.title}
        className="vf-plugins-switch"
        onChange={(on) => send(on)}
      />
    );
  } else if (setting.kind === "choice") {
    control = (
      <select
        className={uiFieldClass}
        aria-label={setting.title}
        disabled={still}
        value={draft}
        onChange={(event) => {
          const at = Number(event.target.value);
          // the menu shows the kept choice until fieldd's next answer says otherwise
          if (at >= 0 && at < setting.options.length) send(setting.options[at]);
        }}
      >
        {draft === "" && <option value="">{SETTINGS_WORDS.choose}</option>}
        {setting.options.map((option, at) => (
          <option key={`${String(option)}-${at}`} value={String(at)}>
            {String(option)}
          </option>
        ))}
      </select>
    );
  } else if (setting.kind === "unsupported") {
    control = <span className="vf-plugins-page-under">{SETTINGS_WORDS.cantDraw}</span>;
  } else {
    const numeric = setting.kind === "integer" || setting.kind === "number";
    const kept = setting.kind === "secret" && got?.isSet === true;
    control = (
      <input
        type={setting.kind === "secret" ? "password" : numeric ? "number" : "text"}
        className={uiFieldClass}
        aria-label={setting.title}
        disabled={still}
        spellCheck={false}
        autoComplete="off"
        step={setting.kind === "integer" ? 1 : setting.kind === "number" ? "any" : undefined}
        min={setting.min ?? undefined}
        max={setting.max ?? undefined}
        placeholder={kept ? SETTINGS_WORDS.saved : undefined}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={sendDraft}
        onKeyDown={(event) => {
          if (event.key === "Enter") sendDraft();
        }}
      />
    );
  }

  return (
    <li className="vf-plugins-setting">
      <span className="vf-plugins-setting-text">
        <span className="vf-plugins-setting-title">{setting.title}</span>
        {setting.description !== null && (
          <span className="vf-plugins-page-under">{setting.description}</span>
        )}
        {act !== null && !asking && (
          // in Remove…'s own frame, so the quiet button keeps its width (`.vf-plugins-remove`)
          <span className="vf-plugins-remove">
            <button
              type="button"
              className="vf-plugins-card-cancel"
              disabled={still}
              onClick={act === "forget" ? () => setAsking(true) : reset}
            >
              {act === "forget" ? SETTINGS_WORDS.forget : SETTINGS_WORDS.toDefault}
            </button>
          </span>
        )}
        {asking && (
          <span className="vf-plugins-remove" data-setting-ask>
            <span className="vf-plugins-card-line">{SETTINGS_WORDS.forgetLine}</span>
            <span className="vf-plugins-card-acts">
              <button
                ref={cancel}
                type="button"
                className="vf-plugins-card-cancel"
                onClick={() => setAsking(false)}
              >
                {REMOVE_WORDS.cancel}
              </button>
              <button
                type="button"
                className="vf-plugins-act"
                data-tone="danger"
                disabled={still}
                onClick={reset}
              >
                {REMOVE_WORDS.confirm}
              </button>
            </span>
          </span>
        )}
        {refused && <span className="vf-plugins-page-refused">{SETTINGS_WORDS.refused}</span>}
        {unread && <span className="vf-plugins-page-refused">{SETTINGS_WORDS.unread}</span>}
      </span>
      {control}
    </li>
  );
}

/** BP-S6: an act's ask, in place (the secret's pattern above, RemoveQuestion's): its line, Cancel
 * leading and holding the keyboard as it stands, the confirm trailing, in the danger ink when it
 * destroys. Under way neither takes a press. */
function Ask({
  ask,
  line,
  busy,
  onCancel,
  onConfirm,
}: {
  ask: PageAsk;
  line: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}): ReactElement {
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    cancel.current?.focus({ preventScroll: true });
  }, []);
  return (
    <span className="vf-plugins-remove" data-setting-ask>
      <span className="vf-plugins-card-line">{line}</span>
      <span className="vf-plugins-card-acts">
        <button
          ref={cancel}
          type="button"
          className="vf-plugins-card-cancel"
          disabled={busy}
          onClick={onCancel}
        >
          {REMOVE_WORDS.cancel}
        </button>
        <button
          type="button"
          className="vf-plugins-act"
          data-tone={ask.destroys ? "danger" : undefined}
          disabled={busy}
          onClick={onConfirm}
        >
          {ask.confirm}
        </button>
      </span>
    </span>
  );
}

/** BP-S6: what an act came to, under its row: its server's words, or a refusal in the attention ink. */
function Said({ outcome }: { outcome: RowOutcome }): ReactElement {
  return outcome.kind === "refused" ? (
    <span className="vf-plugins-page-refused">{outcome.said}</span>
  ) : (
    <span role="status" className="vf-plugins-page-under">
      {outcome.said}
    </span>
  );
}

/** What is said after an act: nothing for one done with no words. */
const toSay = (outcome: RowOutcome): RowOutcome | null =>
  outcome.kind === "done" && outcome.said === null ? null : outcome;

/** An act a door could not answer at all is said as the form says a refusal. */
const UNANSWERED: RowOutcome = { kind: "refused", said: SETTINGS_WORDS.refused };

/** BP-S6: an item's badge (§8 "A pane's browser profile", the chrome's badge): its name in the
 * display's near-white with its light before it, or, with no light, unlit, ringed in the strong
 * hairline. An item whose name and light are its own to change wears it as a button that opens them. */
function Badge({
  item,
  open,
  still,
  onPress,
}: {
  item: RowItem;
  open: boolean;
  still: boolean;
  onPress: (() => void) | null;
}): ReactElement {
  if (item.light === undefined) {
    return <span className="vf-plugins-entry-name">{item.name}</span>;
  }
  const lit = item.light !== null;
  const face = (
    <>
      {lit && <span className="vf-plugins-badge-light" data-light={item.light} />}
      <span className="vf-plugins-badge-name">{item.name}</span>
    </>
  );
  if (onPress === null) {
    return (
      <span className="vf-plugins-badge" data-lit={lit}>
        {face}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="vf-plugins-badge"
      data-lit={lit}
      aria-expanded={open}
      disabled={still}
      onClick={onPress}
    >
      {face}
    </button>
  );
}

/** BP-S6: a name asked for in place (§8 "The bar grown", a choice that asks for values): its label
 * over the field, which takes the keyboard with its words selected, and for an item's change its
 * lights, the current one ringed; its act at the end waits while no name is typed. ↵ in the field
 * presses it. A list's new item also has Cancel, leading. */
function NameField({
  name,
  lights,
  light,
  act,
  busy,
  onCancel,
  onTake,
}: {
  name: string;
  lights: readonly string[];
  light: string | null;
  act: string;
  busy: boolean;
  onCancel: (() => void) | null;
  onTake: (change: RowEdit) => void;
}): ReactElement {
  const [typed, setTyped] = useState(name);
  const [chosen, setChosen] = useState(light);
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);
  const fits = typed.trim().length > 0;
  const take = (): void => {
    if (fits && !busy) onTake({ name: typed, light: chosen });
  };
  return (
    <>
      <label className="vf-plugins-entry-field">
        <span className="vf-plugins-entry-field-label">{ROW_WORDS.name}</span>
        <input
          ref={field}
          className={uiFieldClass}
          value={typed}
          maxLength={NAME_MAX}
          spellCheck={false}
          autoComplete="off"
          disabled={busy}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") take();
          }}
        />
      </label>
      {lights.length > 0 && (
        <span className="vf-plugins-lights">
          {lights.map((one) => (
            <button
              key={one}
              type="button"
              className="vf-plugins-light"
              data-light={one}
              aria-label={ROW_WORDS.lights[one] ?? one}
              aria-pressed={one === chosen}
              disabled={busy}
              onClick={() => setChosen(one)}
            />
          ))}
        </span>
      )}
      <span className="vf-plugins-card-acts">
        {onCancel !== null && (
          <button
            type="button"
            className="vf-plugins-card-cancel"
            disabled={busy}
            onClick={onCancel}
          >
            {REMOVE_WORDS.cancel}
          </button>
        )}
        <button type="button" className="vf-plugins-act" disabled={busy || !fits} onClick={take}>
          {act}
        </button>
      </span>
    </>
  );
}

/** The most a name typed here holds: a browser profile's name's bound (contracts
 * `BROWSER_PROFILE_NAME_MAX`, 40: main holds a create and a rename to it; BP mend 3,
 * 2026-11-28, where this took the record's 64), under a service's
 * (`PLUGIN_LIMITS.TITLE_MAX`). */
const NAME_MAX = BROWSER_PROFILE_NAME_MAX;

interface ServedProps<Row, Door> {
  row: Row;
  door: Door;
  live: boolean;
  away: boolean;
}

/** One change at a time on a row: a second press while one is out sends nothing, and under way
 * the row takes no press. */
function useOneAtATime(live: boolean, away: boolean) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const run = useCallback(
    (request: () => Promise<RowOutcome>, answered: (outcome: RowOutcome) => void): void => {
      if (busyRef.current || !live || away) return;
      busyRef.current = true;
      setBusy(true);
      request()
        .catch(() => UNANSWERED)
        .then(answered)
        .finally(() => {
          busyRef.current = false;
          setBusy(false);
        });
    },
    [live, away],
  );
  return { busy, run };
}

/** BP-S6: a list the plugin keeps, through its door. */
function ListRow({ row, door, live, away }: ServedProps<PageList, ListDoor>): ReactElement {
  const [read, setRead] = useState<RowRead | null>(null);
  const [reads, setReads] = useState(0);
  const [asking, setAsking] = useState<{ readonly item: string; readonly act: string } | null>(
    null,
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // what the last act came to, and where it is said: under an item, or under the list (`null`)
  const [said, setSaid] = useState<{ readonly at: string | null; readonly outcome: RowOutcome }>();
  const { busy, run } = useOneAtATime(live, away);

  // read as the row opens, after its own change and when its server says the list changed; never
  // while fieldd isn't answering
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reads` is the reason to read again
  useEffect(() => {
    if (away) return;
    let current = true;
    door.read().then(
      (answer) => {
        if (current) setRead(answer);
      },
      () => {
        if (current) setRead({ kind: "unread" });
      },
    );
    return () => {
      current = false;
    };
  }, [door, away, reads]);
  useEffect(() => door.onChange?.(() => setReads((n) => n + 1)), [door]);

  const still = !live || away || busy;
  // an act answered: its ask goes, what it came to is said where it was asked, and the list is
  // read again; a name's field goes only once it is taken
  const after = (at: string | null, done: () => void) => (outcome: RowOutcome) => {
    const shown = toSay(outcome);
    setSaid(shown === null ? undefined : { at, outcome: shown });
    setAsking(null);
    if (outcome.kind === "done") done();
    setReads((n) => n + 1);
  };
  const press = (open: () => void) => () => {
    setSaid(undefined);
    open();
  };

  const items = read?.kind === "items" ? read.items : [];
  return (
    <li className="vf-plugins-setting" data-kind="list" data-row={row.key}>
      <span className="vf-plugins-setting-text">
        <span className="vf-plugins-setting-title">{row.title}</span>
        {row.description !== null && (
          <span className="vf-plugins-page-under">{row.description}</span>
        )}
      </span>
      {read?.kind === "unread" && (
        <span className="vf-plugins-page-refused">{SETTINGS_WORDS.unread}</span>
      )}
      {items.length > 0 && (
        <ul className="vf-plugins-entries" aria-label={row.title}>
          {items.map((item) => {
            const acts = row.itemActs.filter((act) => item.acts.includes(act.id));
            const asked =
              asking?.item === item.id ? acts.find((act) => act.id === asking.act) : undefined;
            const edits = item.edits && door.edit !== undefined;
            return (
              <li key={item.id} className="vf-plugins-entry" data-item={item.id}>
                <span className="vf-plugins-entry-row">
                  <span className="vf-plugins-entry-text">
                    <Badge
                      item={item}
                      open={editing === item.id}
                      still={still}
                      onPress={
                        edits
                          ? press(() => {
                              setAsking(null);
                              setAdding(false);
                              setEditing((was) => (was === item.id ? null : item.id));
                            })
                          : null
                      }
                    />
                    {item.line !== null && (
                      <span className="vf-plugins-page-under">{item.line}</span>
                    )}
                  </span>
                  {asked === undefined && acts.length > 0 && (
                    <span className="vf-plugins-entry-acts">
                      {acts.map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          className="vf-plugins-card-cancel"
                          data-tone={act.removes ? "danger" : undefined}
                          disabled={still}
                          onClick={press(() => {
                            setEditing(null);
                            setAdding(false);
                            setAsking({ item: item.id, act: act.id });
                          })}
                        >
                          {act.act}
                        </button>
                      ))}
                    </span>
                  )}
                </span>
                {asked !== undefined && (
                  <Ask
                    ask={asked.ask}
                    line={ROW_WORDS.asked(asked.ask.line, item.name)}
                    busy={busy}
                    onCancel={() => setAsking(null)}
                    onConfirm={() =>
                      run(
                        () => door.act(item, asked.id),
                        after(item.id, () => undefined),
                      )
                    }
                  />
                )}
                {editing === item.id && door.edit !== undefined && (
                  <span className="vf-plugins-entry-edit" data-edit>
                    <NameField
                      name={item.name}
                      lights={door.lights ?? []}
                      light={item.light ?? null}
                      act={ROW_WORDS.done}
                      busy={busy}
                      onCancel={null}
                      onTake={(change) =>
                        run(
                          () => door.edit?.(item, change) ?? Promise.resolve(UNANSWERED),
                          after(item.id, () => setEditing(null)),
                        )
                      }
                    />
                  </span>
                )}
                {said?.at === item.id && <Said outcome={said.outcome} />}
              </li>
            );
          })}
        </ul>
      )}
      {read?.kind === "items" && row.add !== null && door.add !== undefined && (
        <span className="vf-plugins-list-foot">
          {adding ? (
            <span className="vf-plugins-entry-edit" data-add>
              <NameField
                name=""
                lights={[]}
                light={null}
                act={row.add.confirm}
                busy={busy}
                onCancel={() => {
                  setAdding(false);
                  setSaid(undefined);
                }}
                onTake={(change) =>
                  run(
                    () => door.add?.(change.name) ?? Promise.resolve(UNANSWERED),
                    after(null, () => setAdding(false)),
                  )
                }
              />
              {said?.at === null && <Said outcome={said.outcome} />}
            </span>
          ) : (
            <span className="vf-plugins-remove">
              <button
                type="button"
                className="vf-plugins-card-cancel"
                disabled={still}
                onClick={press(() => {
                  setAsking(null);
                  setEditing(null);
                  setAdding(true);
                })}
              >
                {row.add.act}
              </button>
              {said?.at === null && <Said outcome={said.outcome} />}
            </span>
          )}
        </span>
      )}
    </li>
  );
}

/** BP-S6: an act that asks first, through its door. */
function ActRow({ row, door, live, away }: ServedProps<PageAct, ActDoor>): ReactElement {
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState<RowOutcome | null>(null);
  const { busy, run } = useOneAtATime(live, away);
  return (
    <li className="vf-plugins-setting" data-kind="act" data-row={row.key}>
      <span className="vf-plugins-setting-text">
        <span className="vf-plugins-setting-title">{row.title}</span>
        {row.description !== null && (
          <span className="vf-plugins-page-under">{row.description}</span>
        )}
        {asking && (
          <Ask
            ask={row.ask}
            line={row.ask.line}
            busy={busy}
            onCancel={() => setAsking(false)}
            onConfirm={() =>
              run(
                () => door.act(),
                (outcome) => {
                  setSaid(toSay(outcome));
                  setAsking(false);
                },
              )
            }
          />
        )}
        {said !== null && <Said outcome={said} />}
      </span>
      {!asking && (
        <button
          type="button"
          className="vf-plugins-act"
          disabled={!live || away || busy}
          onClick={() => {
            setSaid(null);
            setAsking(true);
          }}
        >
          {row.act}
        </button>
      )}
    </li>
  );
}

/** A served row with the door it is drawn through. */
type Drawn =
  | { readonly row: PageList; readonly door: ListDoor; readonly notice: RowNotice | null }
  | { readonly row: PageAct; readonly door: ActDoor; readonly notice: RowNotice | null };

/** Each served row this window can draw, with its door: one with none here is not drawn. */
function drawnOf(served: readonly PageServedRow[], doors: RowDoors): Drawn[] {
  return served.flatMap((row): Drawn[] => {
    const notice = doors.notice(row);
    if (row.kind === "list") {
      const door = doors.list(row);
      return door === null ? [] : [{ row, door, notice }];
    }
    const door = doors.act(row);
    return door === null ? [] : [{ row, door, notice }];
  });
}

/** The section: its head, the off line, the host's honest states, a row per setting, then the rows
 * that keep no value, and the foot. The controller mounts it once per page opening, so each
 * opening reads every setting again. */
export function PluginSettings({
  id,
  settings,
  port,
  away,
  doors,
}: {
  id: string;
  settings: PageSettings;
  port: PluginsPort;
  away: boolean;
  /** BP-S6: the doors its rows that keep no value are drawn through */
  doors: RowDoors;
}): ReactElement | null {
  // the page is drawn afresh from each registry snapshot: a row's door is resolved once per
  // declared shape, so a snapshot that changes nothing of it never reads it again (S1)
  const shape = JSON.stringify(settings.served);
  const drawn = useMemo(() => drawnOf(JSON.parse(shape) as PageServedRow[], doors), [shape, doors]);
  if (settings.rows.length === 0 && drawn.length === 0) return null;
  const notices = drawn.flatMap(({ notice }, at) =>
    notice !== null && drawn.findIndex((one) => one.notice?.title === notice.title) === at
      ? [notice]
      : [],
  );
  return (
    <section className="vf-plugins-page-section vf-plugins-settings">
      <h3 className="vf-plugins-page-head">{SETTINGS_WORDS.head}</h3>
      {settings.offLine !== null && <p className="vf-plugins-page-note">{settings.offLine}</p>}
      {notices.map((notice) => (
        <UnavailableState
          key={notice.title}
          compact
          title={notice.title}
          description={notice.description}
        />
      ))}
      <ul className="vf-plugins-settings-rows">
        {settings.rows.map((setting) => (
          <SettingRow
            key={setting.key}
            id={id}
            setting={setting}
            port={port}
            live={settings.live}
            away={away}
          />
        ))}
        {/* BP mend 3 (2026-11-28): a row the host serves takes input while the plugin is off, failed or denied */}
        {drawn.map((one) =>
          one.row.kind === "list" ? (
            <ListRow
              key={one.row.key}
              row={one.row}
              door={one.door as ListDoor}
              live={servedRowLive(one.row, settings)}
              away={away}
            />
          ) : (
            <ActRow
              key={one.row.key}
              row={one.row}
              door={one.door as ActDoor}
              live={servedRowLive(one.row, settings)}
              away={away}
            />
          ),
        )}
      </ul>
      <p className="vf-plugins-page-note vf-plugins-settings-foot">{settings.foot}</p>
    </section>
  );
}
