import { ItemLabels } from "./Labels";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { printPath } from "../links";
import { apiJson } from "../auth";
import { errorText } from "../api";
import { isPermanentCameraError } from "../camera";
import CameraModal from "./CameraModal";
import CameraView from "./CameraView";
import Icon from "./Icon";
import PrintControls from "./PrintControls";
import { TrayAmount } from "./TrayPicker";
import {
  describeState,
  formatMinutes,
  hmsCode,
  hmsHelpUrl,
  isBusy,
  printErrorCode,
  type Printer,
  type PrinterStatus,
  loadedTrays,
  plateLabel,
  PREHEAT_MATERIALS,
  type PrintRecord,
  slotLabel,
  type Tray,
  trayLeft,
  traySpecialtyLabel,
} from "../printers";

function temp(t: { current: number; target: number }): string {
  const current = Math.round(t.current);
  return t.target > 0 ? `${current}/${Math.round(t.target)} °C` : `${current} °C`;
}

/** A temperature as a chip: warm while heating to a target. */
function TempChip({ label, icon, t }: { label: string; icon: "thermometer" | "bed" | "box"; t: { current: number; target: number } }) {
  const heating = t.target > 0;
  const reached = heating && Math.abs(t.current - t.target) <= 3;
  return (
    <span
      className={`temp-chip${heating ? " heating" : ""}${reached ? " reached" : ""}`}
      title={`${label}: ${temp(t)}${heating ? (reached ? " (at temperature)" : " (heating)") : ""}`}
    >
      <Icon name={icon} size={14} />
      <span className="temp-label">{label}</span>
      <span className="temp-value">{temp(t)}</span>
    </span>
  );
}

/** When a print with `minutes` left should end, as a local clock time. */
function finishAt(minutes: number): string {
  const end = new Date(Date.now() + minutes * 60_000);
  const sameDay = end.toDateString() === new Date().toDateString();
  const time = end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return sameDay ? time : `${end.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
}

function TraySwatch({
  tray,
  active,
  selected,
  onSelect,
}: {
  tray: Tray;
  active: boolean;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const label = tray.material ? `${tray.name ?? tray.material}, ${trayLeft(tray)}` : "Empty";
  const spec = tray.specialty
    ? ` — Specialty (${traySpecialtyLabel(tray)}): explicit selection only`
    : tray.specialty_source === "override"
      ? ` — Overridden to normal (auto-detected: ${tray.specialty_reason ?? "specialty"})`
      : "";
  const title = `${slotLabel(tray)}: ${label}${active ? " (feeding now)" : ""}${spec}${onSelect ? ". Click to change specialty setting." : ""}`;
  const cls = `tray${active ? " tray-active" : ""}${tray.material ? "" : " tray-empty"}${tray.specialty ? " tray-specialty" : ""}${selected ? " tray-editing" : ""}`;
  const content = (
    <>
      <span className="tray-swatch-head">
        <span className="tray-color" style={tray.color ? { background: tray.color } : undefined} />
        {tray.specialty && <Icon name="sparkles" size={11} className="tray-specialty-icon" />}
      </span>
      <span className="tray-material">{tray.material ?? "—"}</span>
      {tray.material && <TrayAmount tray={tray} />}
    </>
  );
  if (onSelect) {
    return (
      <button type="button" className={`${cls} tray-btn`} title={title} aria-expanded={selected} onClick={onSelect}>
        {content}
      </button>
    );
  }
  return (
    <span className={cls} title={title}>
      {content}
    </span>
  );
}

/** Inline popover/panel to mark a loaded spool as specialty, add a note, or override auto-detection. */
function TraySpecialtyEditor({
  printerId,
  tray,
  onClose,
}: {
  printerId: string;
  tray: Tray;
  onClose: () => void;
}) {
  const isAutoDetected = tray.specialty_source === "auto" || tray.specialty_source === "override";
  const initialMode: "auto" | "manual" | "ordinary" =
    tray.specialty_source === "manual"
      ? "manual"
      : tray.specialty_source === "override"
        ? "ordinary"
        : "auto";
  const [mode, setMode] = useState<"auto" | "manual" | "ordinary">(initialMode);
  const [note, setNote] = useState(() =>
    tray.specialty_source === "manual" && tray.specialty_reason && tray.specialty_reason !== "Marked specialty"
      ? tray.specialty_reason
      : "",
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const save = async () => {
    setSaving(true);
    setErr("");
    try {
      const body =
        mode === "manual"
          ? { specialty: true, note: note.trim() }
          : mode === "ordinary"
            ? { specialty: false }
            : { specialty: null };
      await apiJson(`/api/printers/${printerId}/trays/${tray.slot}/specialty`, "PUT", body);
      onClose();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="tray-specialty-editor" role="region" aria-label={`Specialty setting for ${slotLabel(tray)}`}>
      <div className="tray-specialty-header">
        <span className="tray-color" style={tray.color ? { background: tray.color } : undefined} />
        <strong>
          {slotLabel(tray)} · {tray.name ?? tray.material}
        </strong>
        <button type="button" className="btn-sm btn-ghost btn-icon" onClick={onClose} aria-label="Close">
          <Icon name="x" size={14} />
        </button>
      </div>
      <p className="hint">
        {isAutoDetected
          ? `Auto-detected as specialty (${tray.specialty_reason ?? tray.name ?? tray.material}). Specialty spools are never picked automatically.`
          : "Specialty spools are never picked automatically by tray suggestions, the queue, or agents."}
      </p>
      <div className="segmented" role="radiogroup" aria-label="Spool selection rule">
        <button
          type="button"
          role="radio"
          aria-checked={mode === "auto"}
          className={mode === "auto" ? "active" : undefined}
          onClick={() => setMode("auto")}
        >
          {isAutoDetected ? "Auto (specialty)" : "Normal"}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={mode === "manual"}
          className={mode === "manual" ? "active" : undefined}
          onClick={() => setMode("manual")}
        >
          {isAutoDetected ? "Specialty + note" : "Specialty"}
        </button>
        {isAutoDetected && (
          <button
            type="button"
            role="radio"
            aria-checked={mode === "ordinary"}
            className={mode === "ordinary" ? "active" : undefined}
            onClick={() => setMode("ordinary")}
          >
            Allow auto-pick
          </button>
        )}
      </div>
      {mode === "manual" && (
        <input
          type="text"
          value={note}
          maxLength={120}
          placeholder="Optional note (e.g. Sam's spool, reserved for signs)"
          onChange={(e) => setNote(e.target.value)}
        />
      )}
      {err && <p className="printer-error">{err}</p>}
      <div className="tray-specialty-actions">
        <button type="button" className="btn-sm btn-accent" disabled={saving} onClick={save}>
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn-sm btn-ghost" disabled={saving} onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export default function PrinterCard({
  printer,
  status,
  print,
  managesPrinters,
  openReports,
  showPreview = true,
  actions,
}: {
  printer: Printer;
  status: PrinterStatus | undefined;
  /** The FarmSlicer print using this printer, if any. */
  print?: PrintRecord;
  managesPrinters?: boolean;
  /** Open problem reports (admins). */
  openReports?: number;
  /** Show the live low-fps camera preview on the card. */
  showPreview?: boolean;
  /** Admin buttons. */
  actions?: ReactNode;
}) {
  const { label, tone } = describeState(status);
  const cardRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(true);
  const [camera, setCamera] = useState(false);
  const [previewError, setPreviewError] = useState<{ key: string; message: string } | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [reporting, setReporting] = useState(false);
  const [report, setReport] = useState("");
  const [note, setNote] = useState("");
  const [heatSlot, setHeatSlot] = useState("");
  const [editingSlot, setEditingSlot] = useState<number | null>(null);
  const canEditTrays = !!printer.can_set_equipment || !!managesPrinters;
  const editingTray =
    editingSlot != null ? loadedTrays(status).find((t) => t.slot === editingSlot) ?? null : null;
  // The current or last job's picture (hidden when there is none).
  const job = status?.job_key ?? null;
  const caps = printer.capabilities;
  const [missingPicture, setMissingPicture] = useState<string | null>(null);
  const picture =
    status?.online && job && job !== missingPicture && status.state !== "IDLE"
      ? `/api/printers/${printer.id}/thumbnail?job=${encodeURIComponent(job)}`
      : null;

  const configured = printer.configured;
  const busy = isBusy(status);
  const hasCamera = Boolean(caps?.camera && configured);
  const previewActive = hasCamera && Boolean(status?.online) && showPreview;
  const previewKey = `${printer.id}:${status?.online ? 1 : 0}:${retryNonce}`;
  const activePreviewError = previewError?.key === previewKey ? previewError.message : null;
  const previewPriority = busy || tone === "error" || tone === "paused" ? "active" : "idle";

  // Only stream preview snapshots while this card is near/in the viewport.
  useEffect(() => {
    if (!previewActive || typeof IntersectionObserver === "undefined") return;
    const el = cardRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { rootMargin: "160px 0px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [previewActive]);

  const sendReport = async () => {
    try {
      await apiJson(`/api/printers/${printer.id}/reports`, "POST", { description: report });
      setReporting(false);
      setReport("");
      setNote("Thanks, an admin will have a look.");
    } catch (e) {
      setNote(errorText(e));
    }
  };

  const heat = async (slot: string) => {
    setNote("");
    try {
      if (slot === "off") {
        await apiJson(`/api/printers/${printer.id}/cooldown`, "POST", {});
        setNote("Cooling down.");
      } else {
        const body = slot.startsWith("material:") ? { material: slot.slice(9) } : { slot: Number(slot) };
        const r = await apiJson<{ nozzle: number; bed: number }>(`/api/printers/${printer.id}/preheat`, "POST", body);
        setNote(`Heating: nozzle ${r.nozzle} °C, bed ${r.bed} °C.`);
      }
    } catch (e) {
      setNote(errorText(e));
    }
    setHeatSlot("");
  };

  return (
    <div ref={cardRef} className="card printer-card" data-tone={tone}>
      <div className="printer-header">
        <h3>
          {printer.name}
          {printer.dispatch?.send_mode === "yolo" && (
            <span className="send-mode-yolo" title={`Sends the next queued plate by itself, without asking (set by ${printer.dispatch.set_by ?? "?"})`}>
              YOLO
            </span>
          )}
          {printer.dispatch?.send_mode === "confirm" && (
            <span className="send-mode-confirm" title="Sends the next queued plate once someone says the bed is clear">
              auto
            </span>
          )}
          <ItemLabels kind="printer" id={printer.id} />
        </h3>
        <span className={`printer-state tone-${tone}`}>
          <span className={`status-dot status-${tone}`} />
          {label}
        </span>
      </div>
      {printer.machine_profile && (
        <p className="hint printer-model">
          {printer.machine_profile}
          {printer.nozzle_diameter && ` · ${printer.nozzle_diameter} mm nozzle`}
          {printer.plate_type && ` · ${plateLabel(printer.plate_type)}`}
        </p>
      )}

      {!status && caps && (
        <p className="hint">
          {configured ? "Connecting…" : "Set the printer's address and credentials to connect."}
        </p>
      )}
      {!caps && <p className="hint">FarmSlicer can't talk to {printer.protocol || "these"} printers yet.</p>}
      {status && !status.online && status.connection_error && (
        <p className="printer-error">{status.connection_error}</p>
      )}

      {status?.online && (
        <>
          {previewActive &&
            (activePreviewError ? (
              <div className="printer-camera-unavailable">
                <span className="printer-camera-unavailable-text">
                  <Icon name="camera" size={14} />
                  <span>{activePreviewError}</span>
                </span>
                <button
                  type="button"
                  className="btn-sm btn-ghost btn-icon"
                  onClick={() => {
                    setPreviewError(null);
                    setRetryNonce((n) => n + 1);
                  }}
                  aria-label="Retry camera preview"
                >
                  <Icon name="refresh" size={14} />
                </button>
              </div>
            ) : (
              <div
                className="printer-camera-preview"
                role="button"
                tabIndex={0}
                aria-label={`Open ${printer.name} live camera`}
                onClick={() => setCamera(true)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setCamera(true);
                  }
                }}
              >
                <CameraView
                  printerId={printer.id}
                  mode="preview"
                  priority={previewPriority}
                  paused={!inView || camera}
                  retryNonce={retryNonce}
                  title={printer.name}
                  onStateChange={(state, message) => {
                    // Passing trouble: the preview says so and reconnects by itself.
                    if (state === "error" && message && isPermanentCameraError(message)) {
                      setPreviewError({ key: previewKey, message });
                    } else if (state === "live") {
                      setPreviewError((prev) => (prev?.key === previewKey ? null : prev));
                    }
                  }}
                />
                <span className="printer-camera-expand" aria-hidden="true">
                  <Icon name="expand" size={13} />
                  <span>Watch live</span>
                </span>
              </div>
            ))}

          <div className="printer-temps">
            {status.nozzles.map((n, i) => (
              <TempChip key={i} icon="thermometer" label={status.nozzles.length > 1 ? (i === 0 ? "L" : "R") : "Nozzle"} t={n} />
            ))}
            {status.bed && <TempChip icon="bed" label="Bed" t={status.bed} />}
            {status.chamber != null && status.chamber > 0 && (
              <TempChip icon="box" label="Chamber" t={{ current: status.chamber, target: 0 }} />
            )}
          </div>
          {picture && !previewActive && !busy &&
            (print?.name ? (
              <Link to={printPath(print.id)} title="Watch it print, layer by layer">
                <img className="printer-picture" src={picture} alt="" onError={() => setMissingPicture(job)} />
              </Link>
            ) : (
              <img
                className="printer-picture"
                src={picture}
                alt=""
                title={status.job_name ?? undefined}
                onError={() => setMissingPicture(job)}
              />
            ))}
          {busy && (
            <div className="printer-job">
              <div className="printer-job-head">
                {picture &&
                  (print?.name ? (
                    <Link to={printPath(print.id)} className="printer-job-thumb-link" title="Watch it print, layer by layer">
                      <img className="printer-job-thumb" src={picture} alt="" onError={() => setMissingPicture(job)} />
                    </Link>
                  ) : (
                    <img
                      className="printer-job-thumb"
                      src={picture}
                      alt=""
                      title={status.job_name ?? undefined}
                      onError={() => setMissingPicture(job)}
                    />
                  ))}
                <div className="printer-job-meta">
                  <div className="printer-job-name" title={status.job_file ?? undefined}>
                    {print?.name ? (
                      <Link to={printPath(print.id)} title="Watch it print, layer by layer">
                        {print.name}
                      </Link>
                    ) : (
                      (status.job_name ?? "Untitled")
                    )}
                    {print?.username && <span className="hint"> · {print.username}</span>}
                  </div>
                  <div className="printer-progress">
                    <span className="printer-percent">{status.percent != null ? `${status.percent}%` : "—"}</span>
                    <span className="printer-progress-facts">
                      {status.remaining_minutes != null && (
                        <span title={`Should finish around ${finishAt(status.remaining_minutes)}`}>
                          <Icon name="clock" size={13} /> {formatMinutes(status.remaining_minutes)} left · {finishAt(status.remaining_minutes)}
                        </span>
                      )}
                      {status.total_layers && status.layer != null ? (
                        <span>
                          <Icon name="layers" size={13} /> Layer {status.layer} of {status.total_layers}
                        </span>
                      ) : null}
                    </span>
                  </div>
                </div>
              </div>
              <div className="progress-bar progress-lg">
                <div className="progress-fill" style={{ width: `${status.percent ?? 0}%` }} />
              </div>
              {caps &&
                (print?.can_control ? (
                  <PrintControls print={print} capabilities={caps} status={status} />
                ) : (
                  managesPrinters && (
                    <PrintControls url={`/api/printers/${printer.id}/control`} capabilities={caps} status={status} />
                  )
                ))}
            </div>
          )}
          {print && ["uploading", "starting"].includes(print.status) && (
            <div className="printer-job">
              <div className="printer-job-name">
                {print.status === "uploading" ? "Uploading" : "Starting"} {print.name ?? "a print"}
                {print.username && <span className="hint"> · {print.username}</span>}
              </div>
              {print.status === "uploading" && (
                <div className="progress-bar">
                  <div className="progress-fill" style={{ width: `${print.progress}%` }} />
                </div>
              )}
            </div>
          )}
          {!busy && status.state === "FINISH" && status.job_name && (
            <p className="hint">Last print: {status.job_name}</p>
          )}


          {(status.ams.length > 0 || status.external.length > 0) && (
            <>
              <div className="printer-trays">
                {status.ams.map((unit) => (
                  <div key={unit.id} className="ams-unit" title={unit.humidity != null ? `AMS ${unit.id + 1}, humidity level ${unit.humidity}` : `AMS ${unit.id + 1}`}>
                    {unit.trays.map((t) => (
                      <TraySwatch
                        key={t.slot}
                        tray={t}
                        active={status.active_slot === t.slot}
                        selected={editingSlot === t.slot}
                        onSelect={
                          canEditTrays && t.material
                            ? () => setEditingSlot((cur) => (cur === t.slot ? null : t.slot))
                            : undefined
                        }
                      />
                    ))}
                  </div>
                ))}
                {status.external.map((t) => (
                  <div key={t.slot} className="ams-unit external" title="External spool">
                    <TraySwatch
                      tray={t}
                      active={status.active_slot === t.slot}
                      selected={editingSlot === t.slot}
                      onSelect={
                        canEditTrays && t.material
                          ? () => setEditingSlot((cur) => (cur === t.slot ? null : t.slot))
                          : undefined
                      }
                    />
                  </div>
                ))}
              </div>
              {editingTray && (
                <TraySpecialtyEditor
                  key={`${printer.id}:${editingTray.slot}`}
                  printerId={printer.id}
                  tray={editingTray}
                  onClose={() => setEditingSlot(null)}
                />
              )}
            </>
          )}

          {status.message && <p className="printer-error">{status.message}</p>}
          {status.print_error != null && (
            <p className="printer-error">
              {status.print_error_message ?? "Print error"}{" "}
              <span className="printer-error-code">{printErrorCode(status.print_error)}</span>
            </p>
          )}
          {status.hms.map((h) => (
            <p key={`${h.attr}-${h.code}`} className="printer-error">
              {h.message && <>{h.message} </>}
              <a
                className="printer-error-code"
                href={hmsHelpUrl(h)}
                target="_blank"
                rel="noreferrer"
                title="Bambu's help page for this code"
              >
                HMS {hmsCode(h)}
              </a>
            </p>
          ))}
        </>
      )}

      {status?.online &&
        caps?.heat &&
        !busy &&
        !print &&
        (loadedTrays(status).length > 0 ||
          !caps.filament_mapping ||
          status.nozzles.some((n) => n.target > 0) ||
          (status.bed?.target ?? 0) > 0) && (
        <label className="preheat">
          <Icon name="flame" size={15} />
          <select value={heatSlot} onChange={(e) => heat(e.target.value)} aria-label="Pre-heat">
            <option value="">Pre-heat for…</option>
            {loadedTrays(status).map((t) => (
                <option key={t.slot} value={t.slot}>
                  {t.name ?? t.material} ({t.slot >= 254 ? "external" : `slot ${t.slot + 1}`})
                  {t.remain_g != null || t.remain != null ? ` · ${trayLeft(t)}` : ""}
                </option>
              ))}
            {!caps.filament_mapping &&
              PREHEAT_MATERIALS.map((m) => (
                <option key={m} value={`material:${m}`}>
                  {m}
                </option>
              ))}
            {(status.nozzles.some((n) => n.target > 0) || (status.bed?.target ?? 0) > 0) && (
              <option value="off">Cool down</option>
            )}
          </select>
        </label>
      )}
      {note && <p className="hint">{note}</p>}
      {managesPrinters && !!openReports && (
        <p className="printer-error">
          <Icon name="alert" size={14} /> {openReports} open problem report{openReports === 1 ? "" : "s"}
        </p>
      )}
      {reporting && (
        <div className="report-form">
          <textarea
            value={report}
            onChange={(e) => setReport(e.target.value)}
            placeholder="What's wrong? (clogged nozzle, plate missing, odd noise…)"
            rows={3}
            maxLength={2000}
          />
          <span className="print-controls">
            <button className="btn-sm" disabled={!report.trim()} onClick={sendReport}>
              Send report
            </button>
            <button className="btn-sm" onClick={() => setReporting(false)}>
              Cancel
            </button>
          </span>
        </div>
      )}

      <div className="printer-actions">
        {caps?.camera && configured && (
          <button className="btn-sm" onClick={() => setCamera(true)}>
            <Icon name="camera" /> Camera
          </button>
        )}
        {!reporting && (
          <button className="btn-sm btn-ghost" onClick={() => setReporting(true)} title="Tell the admins something is wrong">
            <Icon name="alert" /> Report a problem
          </button>
        )}
        {actions && <span className="printer-admin-actions">{actions}</span>}
      </div>

      {camera && (
        <CameraModal
          printerId={printer.id}
          printerName={printer.name}
          status={status}
          onClose={() => setCamera(false)}
        />
      )}
    </div>
  );
}
