import { type ArtifactView, ArtifactView as ArtifactViewSchema } from "@vibefield/contracts";
import {
  EmptyState,
  InlineNotice,
  PlaceholderFace,
  UiButton,
  uiFieldClass,
} from "@vibefield/design-kit";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { holdFeed } from "@vibefield/fieldd-client";
import {
  type FormEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { liveAppErrorWords as friendlyError, LOAD_LIVE_APPS } from "./live-app-words";
import type { MadeAppsClient } from "./made-apps";
import "./live-apps.css";

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function createUlid(now = Date.now()): string {
  let time = BigInt(now);
  let prefix = "";
  for (let index = 0; index < 10; index += 1) {
    prefix = CROCKFORD[Number(time & 31n)] + prefix;
    time >>= 5n;
  }
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let random = 0n;
  for (const byte of bytes) random = (random << 8n) | BigInt(byte);
  let suffix = "";
  for (let index = 0; index < 16; index += 1) {
    suffix = CROCKFORD[Number(random & 31n)] + suffix;
    random >>= 5n;
  }
  return `${prefix}${suffix}`;
}

export function pathBasename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  return trimmed.split(/[\\/]/).pop() || "Folder";
}

export function parseArtifactSnapshot(value: unknown): ArtifactView[] | null {
  const parsed = ArtifactViewSchema.array().safeParse(value);
  return parsed.success ? parsed.data : null;
}

type Screen =
  | { kind: "catalog" }
  | { kind: "choose" }
  | { kind: "proxy" }
  | { kind: "folder"; path: string; title: string };

type CatalogState =
  | { phase: "loading" }
  | { phase: "live"; artifacts: ArtifactView[] }
  | { phase: "error"; message: string };

/** Live, on its own island at the Apps shelf's foot since A3 (DESIGN.md §8 "Artifacts — the Artifacts
 * shelf's contents", as amended 2026-12-03): field-app's own since FL-2, on the window's client as the
 * islands are. It stands on the Apps sheet, whose Escape, dim and button close it, so it draws no close
 * of its own. Its
 * header, its region and its words say Live and app, never "artifact", the code's word (MA-D13 (a);
 * §9 "Apps").
 * AP-3 (2026-12-04; the lead's ruling 1): every serve is an icon on the shelf's islands, its acts (open,
 * Favorites, Copy URL, Rename…, Remove) its icon's menu, so Live holds only what serving by hand needs: its
 * head and count, one row with Publish…, the Publish step's two cards and forms, and its honest states.
 * Its list of serves, their tiles and their preview retries retired here. */
export function LiveApps({ client }: { client: MadeAppsClient }): ReactElement {
  const [catalog, setCatalog] = useState<CatalogState>({ phase: "loading" });
  const [subscriptionEpoch, setSubscriptionEpoch] = useState(0);
  const [screen, setScreen] = useState<Screen>({ kind: "catalog" });
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);

  // subscriptionEpoch is the explicit user-triggered retry signal: Try again lets the feed go and
  // holds it anew, which asks again. Item 473 (2026-11-18) — the catalog is the window's shared
  // feed (`holdFeed`, the head's catalog feed holds it too), so one refused for room asks again by
  // itself (item 476) and its line goes when it is answered.
  useEffect(() => {
    setCatalog({ phase: "loading" });
    return holdFeed(client, "artifact.subscribe", {}, (next) => {
      if (next.status === "error") {
        setCatalog({ phase: "error", message: friendlyError(next.error, LOAD_LIVE_APPS) });
        return;
      }
      if (next.status !== "live") return;
      const artifacts = parseArtifactSnapshot(next.data);
      if (artifacts === null) {
        setCatalog({ phase: "error", message: "The app catalog could not be read." });
        return;
      }
      setCatalog({ phase: "live", artifacts });
    });
  }, [client, subscriptionEpoch]);

  const artifacts = catalog.phase === "live" ? catalog.artifacts : [];
  // AP-7c (2026-12-04; DESIGN.md §8, Live as amended that day) — "‹n› shared" counts what VibeField serves in the
  // tailnet: a URL page (a `link` row) serves nothing there, so it is not counted
  const count = artifacts.filter((artifact) => artifact.kind !== "link").length;

  const beginPending = useCallback((operation: string): boolean => {
    if (pendingRef.current !== null) return false;
    pendingRef.current = operation;
    setPending(operation);
    return true;
  }, []);

  const finishPending = useCallback((operation: string): void => {
    if (pendingRef.current !== operation) return;
    pendingRef.current = null;
    setPending(null);
  }, []);

  const returnToCatalog = useCallback(() => {
    setMutationError(null);
    setScreen({ kind: "catalog" });
  }, []);

  // The Add act, under its one name (HN-8, ruling 11): the row's Publish… changes the panel in
  // place to its step, "Publish", and the two choices.
  const beginAdd = useCallback(() => {
    setMutationError(null);
    setScreen({ kind: "choose" });
  }, []);

  const publish = useCallback(
    async (title: string, source: Record<string, unknown>) => {
      const operation = "publish";
      if (!beginPending(operation)) return;
      setMutationError(null);
      try {
        await client.request("artifact.publish", {
          artifactId: createUlid(),
          idempotencyKey: createUlid(),
          title,
          source,
        });
        setScreen({ kind: "catalog" });
      } catch (error) {
        setMutationError(friendlyError(error, "publish this app"));
      } finally {
        finishPending(operation);
      }
    },
    [beginPending, client, finishPending],
  );

  const chooseFolder = useCallback(async () => {
    const operation = "pick-folder";
    if (!beginPending(operation)) return;
    setMutationError(null);
    try {
      const raw = await client.request("shell.dialog.pickFolder", {
        purpose: "artifact.publish",
      });
      if (
        typeof raw !== "object" ||
        raw === null ||
        !("canceled" in raw) ||
        typeof (raw as { canceled?: unknown }).canceled !== "boolean"
      ) {
        setMutationError("The folder picker returned an unreadable result.");
        return;
      }
      if ((raw as { canceled: boolean }).canceled) return;
      const path = (raw as { path?: unknown }).path;
      if (typeof path !== "string" || path.length === 0) {
        setMutationError("The folder picker returned an unreadable result.");
        return;
      }
      setScreen({ kind: "folder", path, title: pathBasename(path) });
    } catch (error) {
      setMutationError(friendlyError(error, "choose a folder"));
    } finally {
      finishPending(operation);
    }
  }, [beginPending, client, finishPending]);

  const content = useMemo(() => {
    if (screen.kind === "choose") {
      return (
        <AddChoice
          pending={pending !== null}
          onBack={returnToCatalog}
          onProxy={() => {
            setMutationError(null);
            setScreen({ kind: "proxy" });
          }}
          onFolder={() => void chooseFolder()}
        />
      );
    }
    if (screen.kind === "proxy") {
      return (
        <ProxyForm
          pending={pending === "publish"}
          onBack={() => setScreen({ kind: "choose" })}
          onPublish={publish}
        />
      );
    }
    if (screen.kind === "folder") {
      return (
        <FolderForm
          key={screen.path}
          path={screen.path}
          initialTitle={screen.title}
          pending={pending === "publish"}
          onBack={() => setScreen({ kind: "choose" })}
          onPublish={publish}
        />
      );
    }
    if (catalog.phase === "loading") {
      return <QuietState title="Loading live apps" detail="Reading the shared catalog…" />;
    }
    if (catalog.phase === "error") {
      return (
        <QuietState title="Live apps unavailable" detail={catalog.message}>
          <UiButton
            variant="primary"
            className="vf-artifact-button"
            onClick={() => setSubscriptionEpoch((value) => value + 1)}
          >
            Try again
          </UiButton>
        </QuietState>
      );
    }
    // The catalog is ONE ROW, its line and Publish… at its end, however many serves stand: each is an
    // icon on the shelf's islands above (AP-3), so the island lists none. MA-D16 (2026-11-24) made the
    // empty catalog this row; AP-3 (2026-12-04) makes every catalog it.
    return (
      <div className="vf-artifact-empty-row">
        <span>Publish a proxy or a folder</span>
        <UiButton className="vf-artifact-button" disabled={pending !== null} onClick={beginAdd}>
          Publish…
        </UiButton>
      </div>
    );
  }, [beginAdd, catalog, chooseFolder, pending, publish, returnToCatalog, screen]);

  return (
    <section className="vf-artifact-panel" aria-label="Live">
      <header className="vf-artifact-header">
        <div>
          <h2>Live</h2>
          <span>{catalog.phase === "live" ? `${count} shared` : "Shared in your tailnet"}</span>
        </div>
      </header>

      {mutationError !== null && (
        <InlineNotice className="vf-artifact-inline-error" tone="error" role="alert">
          {mutationError}
        </InlineNotice>
      )}

      {content}
    </section>
  );
}

function QuietState({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children?: ReactElement;
}): ReactElement {
  return (
    <EmptyState
      className="vf-artifact-quiet"
      title={title}
      description={detail}
      visual={<PlaceholderFace className="vf-artifact-placeholder" />}
      actions={children}
    />
  );
}

function AddChoice({
  pending,
  onBack,
  onProxy,
  onFolder,
}: {
  pending: boolean;
  onBack: () => void;
  onProxy: () => void;
  onFolder: () => void;
}): ReactElement {
  return (
    <div className="vf-artifact-flow">
      <FlowHeading
        title="Publish"
        detail="Choose what this computer should share."
        onBack={onBack}
        disabled={pending}
      />
      {/* Proxy and Folder: two rows in the list form, two cards side by side in the tile form
          (the ruled page's drawing; VibeField DESIGN.md §8 "Artifacts"). */}
      <div className="vf-artifact-choices">
        <button type="button" className="vf-artifact-choice" onClick={onProxy} disabled={pending}>
          <ChoiceIcon kind="proxy" />
          <span>
            <strong>Proxy</strong>
            <small>Share a local site already running on this computer.</small>
          </span>
          <Chevron />
        </button>
        <button type="button" className="vf-artifact-choice" onClick={onFolder} disabled={pending}>
          <ChoiceIcon kind="folder" />
          <span>
            <strong>Folder</strong>
            <small>Serve a folder as a website with Truffle.</small>
          </span>
          <Chevron />
        </button>
      </div>
      {pending && <p className="vf-artifact-pending">Waiting for folder…</p>}
    </div>
  );
}

function ProxyForm({
  pending,
  onBack,
  onPublish,
}: {
  pending: boolean;
  onBack: () => void;
  onPublish: (title: string, source: Record<string, unknown>) => Promise<void>;
}): ReactElement {
  const [scheme, setScheme] = useState<"http" | "https">("http");
  const [port, setPort] = useState("");
  const number = Number(port);
  const valid = Number.isInteger(number) && number >= 1 && number <= 65_535;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || pending) return;
    void onPublish(`localhost:${number}`, { kind: "proxy", scheme, port: number });
  };
  return (
    <form className="vf-artifact-flow" onSubmit={submit}>
      <FlowHeading
        title="Proxy a local site"
        detail="Enter the port your site is listening on."
        onBack={onBack}
        disabled={pending}
      />
      <fieldset className="vf-artifact-segmented">
        <legend className="vf-artifact-sr-only">Source protocol</legend>
        {(["http", "https"] as const).map((value) => (
          <button
            key={value}
            type="button"
            data-active={scheme === value}
            aria-pressed={scheme === value}
            onClick={() => setScheme(value)}
            disabled={pending}
          >
            {value.toUpperCase()}
          </button>
        ))}
      </fieldset>
      <label className="vf-artifact-field">
        <span>Local port</span>
        <input
          className={uiFieldClass}
          type="number"
          min="1"
          max="65535"
          inputMode="numeric"
          placeholder="5173"
          value={port}
          onChange={(event) => setPort(event.target.value)}
          disabled={pending}
          autoFocus
        />
      </label>
      <TailnetFact />
      <UiButton type="submit" variant="primary" disabled={!valid || pending} running={pending}>
        {pending ? "Publishing…" : "Publish proxy"}
      </UiButton>
    </form>
  );
}

function FolderForm({
  path,
  initialTitle,
  pending,
  onBack,
  onPublish,
}: {
  path: string;
  initialTitle: string;
  pending: boolean;
  onBack: () => void;
  onPublish: (title: string, source: Record<string, unknown>) => Promise<void>;
}): ReactElement {
  const [title, setTitle] = useState(initialTitle);
  const [spa, setSpa] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (cleanTitle.length === 0 || pending) return;
    void onPublish(cleanTitle, {
      kind: "folder",
      path,
      ...(spa ? { spaFallback: "/index.html" } : {}),
    });
  };
  return (
    <form className="vf-artifact-flow" onSubmit={submit}>
      <FlowHeading
        title="Share a folder"
        detail="Truffle will publish this folder as a website."
        onBack={onBack}
        disabled={pending}
      />
      <div className="vf-artifact-folder-picked">
        <ChoiceIcon kind="folder" />
        <span>
          <small>Selected folder</small>
          <strong>{pathBasename(path)}</strong>
        </span>
      </div>
      <label className="vf-artifact-field">
        <span>Name</span>
        <input
          className={uiFieldClass}
          value={title}
          maxLength={128}
          onChange={(event) => setTitle(event.target.value)}
          disabled={pending}
        />
      </label>
      <label className="vf-artifact-check">
        <input
          type="checkbox"
          checked={spa}
          onChange={(event) => setSpa(event.target.checked)}
          disabled={pending}
        />
        <span>
          <strong>Single-page app fallback</strong>
          <small>Serve index.html for ordinary missing routes.</small>
        </span>
      </label>
      <TailnetFact />
      <UiButton
        type="submit"
        variant="primary"
        disabled={title.trim().length === 0 || pending}
        running={pending}
      >
        {pending ? "Publishing…" : "Publish folder"}
      </UiButton>
    </form>
  );
}

function FlowHeading({
  title,
  detail,
  onBack,
  disabled = false,
}: {
  title: string;
  detail: string;
  onBack: () => void;
  disabled?: boolean;
}): ReactElement {
  return (
    <div className="vf-artifact-flow-heading">
      <button type="button" onClick={onBack} aria-label="Back" disabled={disabled}>
        <Chevron back />
      </button>
      <span>
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
    </div>
  );
}

function TailnetFact(): ReactElement {
  return (
    <p className="vf-artifact-fact">Opens on devices connected to this tailnet with Tailscale</p>
  );
}

function ChoiceIcon({ kind }: { kind: "proxy" | "folder" }): ReactElement {
  return (
    <FieldGlyph
      name={kind === "proxy" ? "globe" : "folder"}
      size={22}
      className="vf-artifact-choice-icon"
    />
  );
}

function Chevron({ back = false }: { back?: boolean }): ReactElement {
  return (
    <FieldGlyph
      name="chevron"
      size={15}
      className={`vf-artifact-chevron${back ? " is-back" : ""}`}
    />
  );
}
