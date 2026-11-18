import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Modal } from "../../components/Modal";
import { userMessage } from "../../services/errors";
import { runWorkspaceTask } from "../workspace/pending";

interface Picker {
  token: string;
  portraits: [string, string][];
}
interface View {
  name: string;
  notes: string;
  cover: string | null;
  coverImage: string | null;
  album: string[];
  coverAvailable: boolean;
  albumAvailable: boolean;
}
interface Comparison {
  current: View | null;
  backup: View;
  revision: string;
}
const empty = { cover: false, album: false, notes: false };
async function release(token: string) {
  await invoke("close_portrait_backup", { token });
}
export function PortraitRestore({
  path,
  beforeTransfer,
  onDone,
  onClose,
}: {
  path: string;
  beforeTransfer?: () => Promise<void>;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const [picker, setPicker] = useState<Picker | null>(null);
  const [id, setId] = useState("");
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [parts, setParts] = useState(empty);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    let token: string | undefined;
    void runWorkspaceTask(async () => {
      const value = await invoke<Picker>("open_portrait_backup", { path });
      if (active) {
        token = value.token;
        setPicker(value);
        setId(value.portraits[0]?.[0] ?? "");
      } else await release(value.token);
    }).catch((e) => {
      if (active) setError(userMessage(e));
    });
    return () => {
      active = false;
      if (token) void release(token).catch((e) => console.error(e));
    };
  }, [path]);
  useEffect(() => {
    if (!picker || !id) return;
    let active = true;
    void invoke<Comparison>("inspect_backup_portrait", {
      token: picker.token,
      id,
    })
      .then((value) => {
        if (active) setComparison(value);
      })
      .catch((e) => {
        if (active) setError(userMessage(e));
      });
    return () => {
      active = false;
    };
  }, [picker, id, reload]);
  const restore = async () => {
    if (!picker || !comparison || running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await beforeTransfer?.();
      await runWorkspaceTask(async () => {
        await invoke("restore_backup_portrait", {
          token: picker.token,
          id,
          revision: comparison.revision,
          parts,
        });
        await onDone();
      });
    } catch (e) {
      setError(userMessage(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const reset = () => {
    setComparison(null);
    setParts(empty);
    setError("");
  };
  return (
    <Modal
      title="Restore one portrait"
      onClose={() => {
        if (!running.current) onClose();
      }}
    >
      <div className="restore-preview portrait-restore">
        <label>
          Portrait in backup{" "}
          <select
            disabled={busy || !picker}
            value={id}
            onChange={(e) => {
              if (e.target.value === id) return;
              reset();
              setId(e.target.value);
            }}
          >
            {picker?.portraits.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {!comparison && !error && (
          <p role="status">Loading portrait comparison…</p>
        )}
        {comparison && (
          <>
            {!comparison.current && (
              <p>
                This portrait is absent from the catalogue. Restoring creates it
                with its saved name and the parts you select.
              </p>
            )}
            <table>
              <caption>Portrait comparison</caption>
              <thead>
                <tr>
                  <th scope="col">Detail</th>
                  <th scope="col">Current catalogue</th>
                  <th scope="col">Backup</th>
                </tr>
              </thead>
              <tbody>
                {(["cover", "album", "notes"] as const).map((key) => (
                  <tr key={key}>
                    <th scope="row">
                      {{ cover: "Cover", album: "Album", notes: "Notes" }[key]}
                    </th>
                    {[comparison.current, comparison.backup].map((v, i) => (
                      <td key={i}>
                        {!v ? (
                          "—"
                        ) : key === "cover" ? (
                          v.coverImage ? (
                            <img
                              src={v.coverImage}
                              alt={v.name + " cover"}
                              width={80}
                            />
                          ) : (
                            (v.cover ?? "No cover")
                          )
                        ) : key === "album" ? (
                          v.album.length ? (
                            <details>
                              <summary>{v.album.length} photos</summary>
                              {v.album.join(", ")}
                            </details>
                          ) : (
                            "Empty album"
                          )
                        ) : (
                          v.notes || "No notes"
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <fieldset disabled={busy}>
              <legend>Replace these parts from the backup</legend>
              {(["cover", "album", "notes"] as const).map((k) => {
                const missing =
                  (k === "cover" && !comparison.backup.coverAvailable) ||
                  (k === "album" && !comparison.backup.albumAvailable);
                return (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={parts[k]}
                      disabled={missing}
                      onChange={(e) =>
                        setParts({ ...parts, [k]: e.target.checked })
                      }
                    />
                    {
                      {
                        cover: "Cover and crop",
                        album: "Entire photo album",
                        notes: "Portrait notes",
                      }[k]
                    }
                    {missing ? " (photo missing from backup)" : ""}
                  </label>
                );
              })}
            </fieldset>
            <p>
              A safety backup is created before the selected parts are restored.
            </p>
          </>
        )}
        <div className="dialog-footer">
          <button disabled={busy} onClick={onClose}>
            Back
          </button>
          {error && picker && (
            <button
              disabled={busy}
              onClick={() => {
                reset();
                setReload((v) => v + 1);
              }}
            >
              Compare again
            </button>
          )}
          <button
            className="primary"
            disabled={
              busy || !comparison || !Object.values(parts).some(Boolean)
            }
            onClick={() => void restore()}
          >
            {busy ? "Restoring…" : "Restore selected parts"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
