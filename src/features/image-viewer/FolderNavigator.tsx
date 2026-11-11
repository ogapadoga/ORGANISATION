import { useEffect, useState } from "react";
import { viewer, type ViewerFolder, type ViewerFolderRoots } from "./service";

interface FolderNavigation {
  current: string | null;
  revision: number;
  onOpen: (path: string) => void;
}

function folderKey(path: string) {
  return path.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
}

function FolderBranch({
  folder,
  current,
  revision,
  onOpen,
  icon = "📁",
}: FolderNavigation & {
  folder: ViewerFolder;
  icon?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [scan, setScan] = useState<{
    revision: number;
    children: ViewerFolder[];
    error?: string;
  } | null>(null);
  const result = scan?.revision === revision ? scan : null;
  const children = scan?.children;
  const active =
    current !== null && folderKey(current) === folderKey(folder.path);

  useEffect(() => {
    if (!expanded || result) return;
    let active = true;
    void viewer.subfolders(folder.path).then(
      (children) => {
        if (active) setScan({ revision, children });
      },
      (error) => {
        if (active) setScan({ revision, children: [], error: String(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [expanded, result, revision, folder.path]);

  return (
    <li>
      <div className={`iv-folder-row${active ? " iv-folder-active" : ""}`}>
        {result?.children.length === 0 && !result.error ? (
          <span className="iv-folder-chevron" aria-hidden="true" />
        ) : (
          <button
            className="iv-folder-chevron"
            aria-label={`${expanded ? "Collapse" : "Expand"} ${folder.name}`}
            aria-expanded={expanded}
            onClick={() => {
              if (result?.error) setScan(null);
              setExpanded(!expanded);
            }}
          >
            <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
          </button>
        )}
        <button
          className="iv-folder-name"
          title={folder.path}
          aria-current={active ? "location" : undefined}
          onClick={() => onOpen(folder.path)}
        >
          <span aria-hidden="true">{icon}</span>
          <span>{folder.name}</span>
        </button>
      </div>
      <div className="iv-folder-children" hidden={!expanded}>
        {expanded && !result && <p role="status">Loading folders…</p>}
        {result?.error && <p role="alert">{result.error}</p>}
        {!!children?.length && (
          <ul>
            {children.map((child) => (
              <FolderBranch
                key={child.path}
                folder={child}
                current={current}
                revision={revision}
                onOpen={onOpen}
              />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

export function FolderNavigator({
  current,
  revision,
  onOpen,
  onHide,
  hidden,
}: FolderNavigation & {
  onHide: () => void;
  hidden: boolean;
}) {
  const [roots, setRoots] = useState<ViewerFolderRoots | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void viewer.folderRoots().then(
      (result) => {
        if (active) setRoots(result);
      },
      (error) => {
        if (active) setError(String(error));
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const currentName = current?.split(/[/\\]/).filter(Boolean).at(-1);
  return (
    <aside className="iv-folders" aria-label="Folder navigator" hidden={hidden}>
      <div className="iv-folders-heading">
        <h2>Folders</h2>
        <button aria-label="Hide folders" onClick={onHide}>
          ×
        </button>
      </div>
      <div className="iv-folder-tree">
        {current && (
          <div className="iv-folder-current">
            <p>Current folder</p>
            <ul>
              <FolderBranch
                key={current}
                folder={{ name: currentName ?? current, path: current }}
                current={current}
                revision={revision}
                onOpen={onOpen}
              />
            </ul>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {roots && (
          <ul>
            {roots.desktop && (
              <FolderBranch
                folder={roots.desktop}
                current={current}
                revision={revision}
                onOpen={onOpen}
                icon="🖥"
              />
            )}
            {!!roots.libraries.length && (
              <li>
                <details open>
                  <summary>📁 Libraries</summary>
                  <ul className="iv-folder-children">
                    {roots.libraries.map((folder) => (
                      <FolderBranch
                        key={folder.name}
                        folder={folder}
                        current={current}
                        revision={revision}
                        onOpen={onOpen}
                      />
                    ))}
                  </ul>
                </details>
              </li>
            )}
            {roots.oneDrive && (
              <FolderBranch
                folder={roots.oneDrive}
                current={current}
                revision={revision}
                onOpen={onOpen}
                icon="☁"
              />
            )}
            <li>
              <details>
                <summary>🖥 This PC</summary>
                <ul className="iv-folder-children">
                  {roots.drives.map((folder) => (
                    <FolderBranch
                      key={folder.path}
                      folder={folder}
                      current={current}
                      revision={revision}
                      onOpen={onOpen}
                      icon="💽"
                    />
                  ))}
                </ul>
              </details>
            </li>
          </ul>
        )}
      </div>
    </aside>
  );
}
