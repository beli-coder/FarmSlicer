// The videos a print's printer recorded of it (src/videos.rs): the full
// recording and the timelapse, to watch here or download. Nothing is asked of
// the printer until this is on the page, and the player then fetches only
// the parts that are watched.

import { useState } from "react";
import { formatSize, useJson } from "../api";
import { useUpdateHold } from "../appUpdate";
import { coverage, videoLabel, type PrintVideo, type PrintVideoList } from "../printVideos";
import type { PrintRecord } from "../printers";
import Icon from "./Icon";

export default function PrintVideos({ print }: { print: PrintRecord }) {
  const [rev, setRev] = useState(0);
  const { data, error } = useJson<PrintVideoList>(`/api/prints/${print.id}/videos`, rev);
  const [picked, setPicked] = useState<string | null>(null);
  const again = () => setRev((r) => r + 1);

  if (error) {
    return (
      <section className="print-videos" aria-label="Videos">
        <p className="login-error">{error}</p>
        <button className="btn-sm" onClick={again}>
          Try again
        </button>
      </section>
    );
  }
  if (!data) {
    return (
      <section className="print-videos" aria-label="Videos">
        <p className="hint" role="status">
          Asking {print.printer_name} for its videos…
        </p>
      </section>
    );
  }
  const video = data.videos.find((v) => v.key === picked) ?? data.videos[0];
  if (!video) {
    return (
      <section className="print-videos" aria-label="Videos">
        <p className="hint">
          {data.note === "cant_tell"
            ? `${print.printer_name} no longer has this print's file, so its videos can't be told from other prints'.`
            : `${print.printer_name} has no video of this print. It records while "Auto-record monitoring" is on in its camera settings, and replaces the oldest recordings when its storage fills up. For a timelapse, turn on Timelapse when you print.`}
        </p>
      </section>
    );
  }
  return (
    <section className="print-videos" aria-label="Videos">
      {data.videos.length > 1 && (
        <div className="segmented" role="radiogroup" aria-label="Which video">
          {data.videos.map((v) => (
            <button
              key={v.key}
              role="radio"
              aria-checked={v === video}
              className={v === video ? "active" : ""}
              onClick={() => setPicked(v.key)}
            >
              {videoLabel(v, data.videos)}
            </button>
          ))}
        </div>
      )}
      {video.playable ? (
        <Player key={`${video.url}#${rev}`} video={video} onRetry={again} />
      ) : (
        <p className="hint">This printer records AVI files, which browsers can't play. Download it to watch it.</p>
      )}
      <div className="print-video-facts">
        <a className="btn-sm" href={`${video.url}&download=1`} download>
          <Icon name="download" /> Download ({formatSize(video.bytes)})
        </a>
        <span className="hint">{coverage(video, print)}</span>
      </div>
    </section>
  );
}

function Player({ video, onRetry }: { video: PrintVideo; onRetry: () => void }) {
  const [state, setState] = useState<"opening" | "ready" | "failed">("opening");
  const [playing, setPlaying] = useState(false);
  const [problem, setProblem] = useState("");
  // A new build doesn't reload the page under someone watching.
  useUpdateHold(playing, "a video is playing");

  // The element doesn't say what the server answered, so ask for one byte.
  const failed = async () => {
    setState("failed");
    setPlaying(false);
    try {
      const res = await fetch(video.url, { headers: { Range: "bytes=0-0" } });
      const body = res.ok ? null : ((await res.json()) as { error?: string });
      setProblem(body?.error ?? "The video stopped.");
    } catch {
      setProblem("Can't reach FarmSlicer.");
    }
  };

  if (state === "failed") {
    return (
      <div className="print-video-failed">
        <p className="login-error">{problem || "The video stopped."}</p>
        <button className="btn-sm" onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  }
  return (
    <>
      <video
        src={video.url}
        controls
        playsInline
        preload="metadata"
        aria-label={video.kind === "timelapse" ? "Timelapse" : "Full recording"}
        onLoadedMetadata={() => setState("ready")}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => void failed()}
      />
      <p className="hint" role="status">
        {state === "opening"
          ? video.files > 20
            ? `Opening the recording. The printer keeps it in ${video.files} pieces, so this can take half a minute.`
            : "Opening the video…"
          : video.kind === "recording"
            ? "Skip to any point: only what you watch is loaded from the printer."
            : ""}
      </p>
    </>
  );
}
