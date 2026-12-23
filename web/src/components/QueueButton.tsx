import { useState } from "react";
import { Link } from "react-router";
import { Group, Input, NumberField } from "react-aria-components";
import { apiJson } from "../auth";
import { errorText } from "../api";
import { SelectField } from "./Choice";

/**
 * "Add to queue": a job's plates, each to be printed `count` times; with
 * `printer`, only on that printer (it takes them as it frees up).
 */
export default function QueueButton({
  jobId,
  plates,
  printer,
}: {
  jobId: string;
  plates: number[];
  printer?: { id: string; name: string } | null;
}) {
  const [open, setOpen] = useState(false);
  const [plate, setPlate] = useState("all");
  const [count, setCount] = useState(1);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const add = async () => {
    setError("");
    try {
      const added = await apiJson<unknown[]>("/api/queue", "POST", {
        job_id: jobId,
        ...(plate === "all" ? {} : { plate: Number(plate) }),
        count,
        ...(printer ? { printer_id: printer.id } : {}),
      });
      setMessage(`${added.length === 1 ? "Queued" : `${added.length} queued`}${printer ? ` for ${printer.name}` : ""}`);
      setOpen(false);
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!open)
    return (
      <>
        <button className="btn-sm" onClick={() => setOpen(true)}>
          {printer ? `Queue for ${printer.name}…` : "Add to queue…"}
        </button>
        {message && (
          <span className="hint">
            {message} · <Link to="/queue">View queue</Link>
          </span>
        )}
      </>
    );
  return (
    <span className="add-item">
      {plates.length > 1 && (
        <SelectField
          className="queue-plate"
          ariaLabel="Plate"
          value={plate}
          onChange={setPlate}
          options={[{ id: "all", label: "Every plate" }, ...plates.map((p) => ({ id: String(p), label: `Plate ${p}` }))]}
        />
      )}
      <NumberField
        className="number-field count-field"
        aria-label="How many times"
        minValue={1}
        maxValue={200}
        value={count}
        onChange={(n) => setCount(Number.isFinite(n) ? n : 1)}
        formatOptions={{ maximumFractionDigits: 0 }}
      >
        <Group className="number-group">
          <span aria-hidden="true">×</span>
          <Input />
        </Group>
      </NumberField>
      <button className="btn-sm btn-accent" onClick={add}>
        Queue
      </button>
      <button className="btn-sm" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {error && <span className="printer-error">{error}</span>}
    </span>
  );
}
