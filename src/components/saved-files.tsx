"use client";
// Uploaded files kept for everyone (owner, 9 Dec 2026): open one instead of uploading it again; Remove only hides it
// (its searched results stay saved, so uploading it again shows them as before).
import { useEffect, useState } from "react";
import { browserId, hideFile, listFiles, type FilePage, type SavedFile } from "@/lib/saved-files";

const when = (t: number) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function SavedFiles({ page, refreshKey, activeId, onOpen, disabled }: {
  page: FilePage; refreshKey?: number; activeId?: string; onOpen: (f: SavedFile) => void; disabled?: boolean;
}) {
  const [files, setFiles] = useState<SavedFile[] | null>(null);
  const [me, setMe] = useState("");
  useEffect(() => {
    let live = true;
    void listFiles(page).then((f) => { if (live) { setFiles(f); setMe(browserId()); } });
    return () => { live = false; };
  }, [page, refreshKey]);
  if (!files || !files.length) return null;
  return (
    <details className="saved-files" open>
      <summary>Uploaded files ({files.length})</summary>
      <ul>
        {files.map((f) => {
          const mine = f.browserId && f.browserId === me;
          const done = f.total && f.searched >= f.total;
          return (
            <li key={f.id} className={f.id === activeId ? "is-active" : ""}>
              <div className="sf-main">
                <strong title={f.name}>{f.name || "Untitled file"}</strong>
                <span className="sf-meta">
                  {f.rows.toLocaleString()} rows · uploaded {when(f.uploadedAt)}
                  {mine ? "" : <em className="sf-other"> · uploaded on another computer</em>}
                </span>
                <span className="sf-meta">
                  {f.scannedAt ? <>{done ? "all" : `${f.searched.toLocaleString()} of ${f.total.toLocaleString()}`} searched · last {when(f.scannedAt)}</> : "not searched yet"}
                </span>
              </div>
              <div className="sf-actions">
                <button type="button" className="pc-small-btn" disabled={disabled || f.id === activeId} onClick={() => onOpen(f)}>{f.id === activeId ? "Loaded" : "Load file"}</button>
                <button type="button" className="pc-linkbtn" disabled={disabled}
                  onClick={async () => { if (!window.confirm(`Remove "${f.name}" from the list? Its search results stay saved.`)) return; await hideFile(f.id); setFiles((cur) => (cur ?? []).filter((x) => x.id !== f.id)); }}>Remove</button>
              </div>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
