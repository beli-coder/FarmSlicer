// What a printer has of a print (GET /api/prints/{id}/videos, src/videos.rs),
// and how the page words it. No DOM: web/test/printVideos.test.ts.

import { formatDuration } from "./api";

export interface PrintVideo {
  key: string;
  kind: "recording" | "timelapse";
  /** Browsers can play it; otherwise it's only for downloading (AVI). */
  playable: boolean;
  bytes: number;
  /** How many files the printer keeps it in. */
  files: number;
  /** What it covers, UTC "YYYY-MM-DD HH:MM:SS", when known. */
  starts_at: string | null;
  ends_at: string | null;
  url: string;
}

export interface PrintVideoList {
  videos: PrintVideo[];
  /** "cant_tell": the printer can't say which videos are this print's. */
  note: "cant_tell" | null;
}

/** A video's name among the ones offered with it. */
export function videoLabel(video: PrintVideo, all: PrintVideo[]): string {
  if (video.kind === "timelapse") return "Timelapse";
  const recordings = all.filter((v) => v.kind === "recording");
  return recordings.length > 1 ? `Recording ${recordings.indexOf(video) + 1}` : "Full recording";
}

const time = (sqlite: string) => Date.parse(`${sqlite.replace(" ", "T")}Z`) / 1000;

/** Missing less than this at the start isn't worth a word: the printer
 *  starts recording a little after the print does. */
const MISSING_SECONDS = 10 * 60;

/** What the download holds and what's missing from it. */
export function coverage(video: PrintVideo, print: { started_at: string | null; finished_at: string | null }): string {
  if (video.kind === "timelapse") return "";
  const pace = "Downloading it can take as long as the recording itself.";
  if (!video.starts_at || !video.ends_at || !print.started_at) return pace;
  const missing = time(video.starts_at) - time(print.started_at);
  if (missing < MISSING_SECONDS) return pace;
  const kept = formatDuration(time(video.ends_at) - time(video.starts_at));
  const whole = print.finished_at ? ` of ${formatDuration(time(print.finished_at) - time(print.started_at))}` : "";
  return `Only the last ${kept}${whole} is left: the printer records over its oldest video when its storage is full. ${pace}`;
}
