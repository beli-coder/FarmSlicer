import { useEffect, useState } from "react";
import { CAMERA_MODAL_LARGE_KEY, readBoolPref, writeBoolPref } from "../camera";
import { describeState, formatMinutes, isBusy, type PrinterStatus } from "../printers";
import CameraView from "./CameraView";
import Icon from "./Icon";

export default function CameraModal({
  printerId,
  printerName,
  status,
  initialLarge,
  onClose,
}: {
  printerId: string;
  printerName: string;
  status?: PrinterStatus;
  initialLarge?: boolean;
  onClose: () => void;
}) {
  const [large, setLarge] = useState(() => initialLarge ?? readBoolPref(CAMERA_MODAL_LARGE_KEY, false));

  const toggleLarge = () => {
    setLarge((prev) => {
      const next = !prev;
      writeBoolPref(CAMERA_MODAL_LARGE_KEY, next);
      return next;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.fullscreenElement) return;
        e.preventDefault();
        onClose();
      } else if (
        (e.key === "l" || e.key === "L") &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        setLarge((prev) => {
          const next = !prev;
          writeBoolPref(CAMERA_MODAL_LARGE_KEY, next);
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const { label, tone } = describeState(status);
  const busy = isBusy(status);
  const nozzle = status?.nozzles[0];

  return (
    <div
      className={`modal-backdrop${large ? " modal-backdrop-theater" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${printerName} camera`}
      onClick={onClose}
    >
      <div className={`modal camera-modal${large ? " camera-modal-large" : ""}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header camera-modal-header">
          <div className="camera-modal-title">
            <h3>{printerName}</h3>
            {status && (
              <span className={`printer-state tone-${tone}`}>
                <span className={`status-dot status-${tone}`} />
                {label}
              </span>
            )}
            {status?.online && (
              <span className="camera-modal-telemetry">
                {busy && status.percent != null && <strong>{status.percent}%</strong>}
                {busy && status.remaining_minutes != null && (
                  <span>{formatMinutes(status.remaining_minutes)} left</span>
                )}
                {nozzle && (
                  <span>
                    <Icon name="thermometer" size={13} /> {Math.round(nozzle.current)}°C
                  </span>
                )}
                {status.bed && (
                  <span>
                    <Icon name="bed" size={13} /> {Math.round(status.bed.current)}°C
                  </span>
                )}
              </span>
            )}
          </div>
          <div className="camera-modal-actions">
            <button
              type="button"
              className={`btn-sm btn-ghost${large ? " camera-size-active" : ""}`}
              onClick={toggleLarge}
              title={large ? "Standard window size (L)" : "Fill window (L)"}
              aria-pressed={large}
            >
              <Icon name={large ? "shrink" : "expand"} />
              <span>{large ? "Smaller" : "Larger"}</span>
            </button>
            <button
              type="button"
              className="btn-sm btn-ghost btn-icon"
              onClick={onClose}
              aria-label="Close"
              title="Close (Esc)"
            >
              <Icon name="x" />
            </button>
          </div>
        </div>
        <CameraView
          printerId={printerId}
          mode="live"
          controls
          expanded={large}
          onToggleExpand={toggleLarge}
          title={printerName}
        />
      </div>
    </div>
  );
}
