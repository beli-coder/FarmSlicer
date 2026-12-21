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
  /** When the print's layers began: the printer's layer (1-based), Unix seconds. */
  layers: [number, number][];
}

/** A video's name among the ones offered with it. */
export function videoLabel(video: PrintVideo, all: PrintVideo[]): string {
  if (video.kind === "timelapse") return "Timelapse";
  const recordings = all.filter((v) => v.kind === "recording");
  return recordings.length > 1 ? `Recording ${recordings.indexOf(video) + 1}` : "Full recording";
}

/** SQLite's UTC "YYYY-MM-DD HH:MM:SS" in Unix seconds. */
export const time = (sqlite: string) => Date.parse(`${sqlite.replace(" ", "T")}Z`) / 1000;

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

// -- The player's time bar ---------------------------------------------------

/** What the bar spans, in seconds: Unix time for a recording (so it and the
 *  live view share one bar), from 0 for a timelapse. */
export interface Timeline {
  from: number;
  /** Where what can be played ends. While the print runs that's a few
   *  minutes ago: the printer saves its recording in pieces. */
  saved: number;
  /** Now while the print runs, else the same as `saved`. */
  to: number;
}

/** A place on it: a time, or the live view at its end. */
export type Place = number | "live";

/** `now`: while there's a live view. Null when the video has no times. */
export function recordingTimeline(video: PrintVideo, now: number | null): Timeline | null {
  if (!video.starts_at || !video.ends_at) return null;
  const from = time(video.starts_at);
  const saved = Math.max(from + 1, time(video.ends_at));
  return { from, saved, to: now === null ? saved : Math.max(saved, now) };
}

/** Landing right at the end of what's saved would be over at once. */
const LEAD_IN = 10;
const newest = (t: Timeline) => Math.max(t.from, t.saved - LEAD_IN);

/** Where a click at `at` goes. Between what's saved and now there's nothing
 *  to play, so it goes to the nearer of the two; the bar's last bit is
 *  always live, however long the bar. */
export function landing(at: number, t: Timeline, live: boolean): Place {
  const x = Math.min(t.to, Math.max(t.from, at));
  if (!live) return Math.min(x, t.saved);
  if (t.to - x < (t.to - t.from) * 0.015) return "live";
  if (x <= t.saved) return x;
  return x - t.saved < t.to - x ? newest(t) : "live";
}

/** Where a key press goes. From live, a step back is to the newest saved. */
export function step(place: Place, by: number, t: Timeline, live: boolean): Place {
  if (place === "live") return by === -Infinity ? t.from : by < 0 ? newest(t) : "live";
  const x = Math.max(t.from, place + by);
  return x <= t.saved ? x : live ? "live" : t.saved;
}

/** The time on the bar at `seconds` into a video of `duration`, and back.
 *  A recording's pieces follow each other without gaps, so the two run
 *  together. */
export function clockAt(seconds: number, duration: number, t: Timeline): number {
  return duration > 0 ? t.from + (seconds / duration) * (t.saved - t.from) : t.from;
}

export function secondsAt(clock: number, duration: number, t: Timeline): number {
  const part = (clock - t.from) / (t.saved - t.from);
  return Math.min(1, Math.max(0, part)) * duration;
}

/** "1:05", "2:03:09". */
export function playTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number) => String(n).padStart(2, "0");
  const [h, m] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60)];
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
