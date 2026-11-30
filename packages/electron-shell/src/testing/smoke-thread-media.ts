// HR-V5 (prf-9's mend, 2026-11-30; S10.5 and S10.6 as rosetta's room at 0.1.12 draws them; DESIGN.md §8
// "Pictures and videos", HR-D29 (a)) — THE MEDIA OF CHAT'S THREAD, AS RUNG 11m READS THEM. The source of ONE function
// the rung runs in the page over the thread's flow, `(flow) => ({ pictures, videos })`: kept here so a test runs the
// same text over a tree it builds.
//
// The shared conversation view draws one reply's media three ways:
//   · one picture alone: `figure.tr-conv-media[data-count="1"]`, the picture itself;
//   · one video alone: its tile, `figure.tr-conv-video[data-video]`, which wraps a video face of its own
//     (`figure.tr-att__video`) when it is the room's tile;
//   · two or more, or pictures with a video: ONE rail, `figure.tr-conv-media[data-count=N]`, whose count holds its
//     videos too, each of them a `figure.tr-att__video[data-video]` inside it.
// So a picture is a rail's count less the videos that rail holds, and a video is a lone tile or a video inside a rail:
// the faces are read inside the rails alone, so a lone video's tile and its own face are one video.

/** `(flow: Element | null) => { pictures: number; videos: string[] }`, as source for `executeJavaScript`. */
export const THREAD_MEDIA = `((flow) => {
  if (flow === null) return { pictures: 0, videos: [] };
  const rails = [...flow.querySelectorAll("figure.tr-conv-media")];
  const inRails = rails.map((rail) => [...rail.querySelectorAll("figure.tr-att__video")]);
  const pictures = rails.reduce(
    (sum, rail, index) => sum + (Number(rail.getAttribute("data-count")) || 0) - inRails[index].length,
    0,
  );
  const videos = [...flow.querySelectorAll("figure.tr-conv-video"), ...inRails.flat()].map(
    (figure) => figure.getAttribute("data-video") ?? "",
  );
  return { pictures, videos };
})`;
