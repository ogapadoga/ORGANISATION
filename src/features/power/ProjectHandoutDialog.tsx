import { useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { Modal } from "../../components/Modal";
import { userMessage } from "../../services/errors";
import type { Portrait } from "../../types/domain";
import { runWorkspaceTask } from "../workspace/pending";
import { powerApi } from "./service";
import type { Member, Project } from "./types";
import {
  handoutFields,
  handoutRows,
  handoutCsv,
  exportHandoutPdf,
  type HandoutField,
} from "./projectHandout";

export function ProjectHandout({
  project,
  members,
  people,
}: {
  project: Project;
  members: Member[];
  people: Map<string, Portrait>;
}) {
  const [open, setOpen] = useState(false),
    [picks, setPicks] = useState(false),
    [format, setFormat] = useState<"pdf" | "csv">("pdf");
  const [fields, setFields] = useState<HandoutField[]>(["name"]),
    [photos, setPhotos] = useState(true);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const count = picks
    ? members.filter((m) => m.decision === "pick").length
    : members.length;
  const available = Object.keys(handoutFields) as HandoutField[];
  async function write() {
    if (busy) return;
    setMessage("");
    setError("");
    setBusy(true);
    try {
      await runWorkspaceTask(async () => {
        const rows = handoutRows(members, people, picks);
        const selected = available.filter((f) => fields.includes(f));
        const path = await save({
          title: "Save project handout",
          defaultPath: "Studio handout." + format,
          filters: [
            {
              name: format === "pdf" ? "PDF contact sheet" : "CSV",
              extensions: [format],
            },
          ],
        });
        if (!path) return;
        let missing = 0;
        if (format === "csv")
          await powerApi.csv(path, handoutCsv(rows, selected));
        else missing = await exportHandoutPdf(path, rows, selected, photos);
        setMessage(
          `Saved ${rows.length} ${rows.length === 1 ? "portrait" : "portraits"} to ${path}.${missing ? ` ${missing} unavailable photos are shown as placeholders.` : ""}`,
        );
      });
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        onClick={() => {
          setOpen(true);
          setMessage("");
          setError("");
        }}
      >
        Export project handout…
      </button>
      {open && (
        <Modal
          title="Export project handout"
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <p>{project.name}</p>
          <fieldset
            disabled={busy}
            onChange={() => {
              setMessage("");
              setError("");
            }}
          >
            <legend>Handout options</legend>
            <label>
              Portraits
              <select
                aria-label="Handout portraits"
                value={picks ? "picks" : "all"}
                onChange={(e) => setPicks(e.target.value === "picks")}
              >
                <option value="all">Whole roster</option>
                <option value="picks">Picks only</option>
              </select>
            </label>
            <label>
              Format
              <select
                aria-label="Handout format"
                value={format}
                onChange={(e) =>
                  setFormat(e.target.value === "csv" ? "csv" : "pdf")
                }
              >
                <option value="pdf">PDF contact sheet</option>
                <option value="csv">CSV spreadsheet</option>
              </select>
            </label>
            <fieldset className="power-checks">
              <legend>Include in export</legend>
              {format === "pdf" && (
                <label>
                  <input
                    type="checkbox"
                    checked={photos}
                    onChange={(e) => setPhotos(e.target.checked)}
                  />
                  Photos
                </label>
              )}
              {available.map((f) => (
                <label key={f}>
                  <input
                    type="checkbox"
                    checked={fields.includes(f)}
                    onChange={(e) =>
                      setFields((current) =>
                        e.target.checked
                          ? [...current, f]
                          : current.filter((v) => v !== f),
                      )
                    }
                  />
                  {handoutFields[f]}
                </label>
              ))}
            </fieldset>
          </fieldset>
          <p>
            {count} {count === 1 ? "portrait" : "portraits"} in project order
          </p>
          <div className="dialog-footer">
            <button disabled={busy} onClick={() => setOpen(false)}>
              Close
            </button>
            <button
              className="primary"
              disabled={
                busy ||
                !count ||
                (!fields.length && !(format === "pdf" && photos))
              }
              onClick={() => void write()}
            >
              {busy ? "Exporting…" : "Export " + format.toUpperCase() + "…"}
            </button>
          </div>
          {message && <p role="status">{message}</p>}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </>
  );
}
