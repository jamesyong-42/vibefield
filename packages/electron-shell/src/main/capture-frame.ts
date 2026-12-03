// A PAGE CAPTURE ASKED BEFORE THE PAGE'S FIRST FRAME (the Electron 45 upgrade, 2026-12-02).
//
// `webContents.capturePage()` copies what Chromium's compositor holds for the page. Asked the moment a load
// resolves, there may be nothing to copy yet: the renderer has run the document and has not presented a frame.
//
// Measured on this Mac with one probe on each build, a window never shown (`paintWhenInitiallyHidden`, its
// throttling off) captured the moment `loadURL` resolved, five windows each:
//   Electron 43.1.1 (Chromium 150): the capture was held until the frame stood, 5 of 5, answered in 5 to 19 ms;
//   Electron 45.5.0 (Chromium 156): the capture was rejected at once with `UnknownVizError`, 5 of 5, within 1 ms,
//   and the same capture asked 11 ms later was answered, 5 of 5;
//   Electron 45.6.0, the pin (measured 2026-12-03): the same, 5 of 5 rejected and 5 of 5 answered 11 ms later.
// So a caller that captures right after a load asks again on a short beat while the refusal is one of these.
//
// The shipping preview capture, measured the same day (`ArtifactPreviewCapture` on its own window factory, a page
// served over HTTPS, five captures each): on 43.1.1 5 of 5 committed their thumbnail; on 45.5.0 0 of 5 did before
// it asked again (each failed INTERNAL in about 100 ms) and 5 of 5 after, one beat later than on 43.1.1 (about
// 140 ms a capture against 110), the picture the page's own. On 45.6.0 (2026-12-03) the same: 0 of 5 before, 5 of 5 after.
//
// The names are Electron's own (`CopyFromSurfaceErrorToString`, `shell/browser/api/electron_api_web_contents.cc`,
// the same seven in 43.1.1 and 45.6.0), each the whole message of the rejection. `UnknownVizError` is the one
// measured. The other three are taken by what they say of the compositor at that instant (an empty copy, the
// page's surface replaced under the copy, the frame gone), not measured. `Unknown`, `Not implemented` and
// `Timeout` are not here: asking again is not known to help them.

const NO_FRAME_YET: ReadonlySet<string> = new Set([
  "UnknownVizError",
  "VizSentEmptyBitmap",
  "EmbeddingTokenChanged",
  "Frame Gone",
]);

/** A `capturePage()` rejection that says Chromium held no frame of the page to copy at that instant. */
export function isNoFrameYet(error: unknown): boolean {
  return error instanceof Error && NO_FRAME_YET.has(error.message);
}
