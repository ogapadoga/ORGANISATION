import { userMessage } from "../../services/errors";
import { ProfileUsedIn } from "./ProfileUsedIn";
import type { SearchTarget } from "../power/workspaceSearch";
import { ProfileExtras } from "../power/ProfileExtras";
import { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Modal } from "../../components/Modal";
import type { Portrait, Section } from "../../types/domain";
import type { Tag, ThemePreset } from "../tags/types";
import { resolveTheme, themeStyle } from "../tags/themes";
import { TagAssignment } from "../tags/TagAssignment";
import { installClipboardPhoto } from "../photo-installation/service";
import "./profile.css";
import { PortraitDialog } from "../../components/PortraitDialog";
import { ProfileFields } from "../workspace/ProfileFields";
import { dragOut } from "../portrait-drag/dragOut";

export function PortraitProfile({
  portrait,
  sections,
  tags,
  presets,
  availableTags,
  onSaved,
  onClose,
  onTag,
  onOpenRecord,
}: {
  portrait: Portrait;
  sections: Section[];
  tags: Tag[];
  presets: ThemePreset[];
  availableTags: Tag[];
  onSaved: () => Promise<unknown>;
  onClose: () => void;
  onTag: (id: string) => void;
  onOpenRecord?: (target: SearchTarget) => void;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const section = sections.find((item) => item.id === portrait.sectionId);
  const [editingDetails, setEditingDetails] = useState(false);
  const [editingTags, setEditingTags] = useState(false);
  const photoRef = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [photoMessage, setPhotoMessage] = useState<{
    kind: "status" | "alert";
    text: string;
  } | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const pastePhoto = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setSavingPhoto(true);
    setPhotoMessage(null);
    try {
      await installClipboardPhoto({
        kind: "portrait",
        id: portrait.id,
        name: portrait.displayName,
      });
      try {
        // Refresh the shared catalogue even if the profile was closed during saving.
        await onSaved();
        if (mounted.current)
          setPhotoMessage({ kind: "status", text: "Photo saved." });
      } catch (error) {
        if (mounted.current)
          setPhotoMessage({
            kind: "alert",
            text: `Photo saved. Close and reopen the profile to refresh it. ${userMessage(error)}`,
          });
      }
    } catch (error) {
      if (mounted.current)
        setPhotoMessage({
          kind: "alert",
          text: `Photo not changed. Copy a picture or screenshot and try again. ${userMessage(error)}`,
        });
    } finally {
      pending.current = false;
      if (mounted.current) setSavingPhoto(false);
    }
  }, [portrait.id, portrait.displayName, onSaved]);
  useEffect(() => {
    if (editingTags || editingDetails) return;
    const dialog = photoRef.current?.closest("dialog");
    if (!dialog) return;
    const paste = (event: Event) => {
      if (
        event.defaultPrevented ||
        (event.target instanceof Element &&
          event.target.closest(
            'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
          ))
      )
        return;
      event.preventDefault();
      void pastePhoto();
    };
    const keydown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "v"
      ) {
        if (event.repeat) {
          event.preventDefault();
          return;
        }
        paste(event);
      }
    };
    dialog.addEventListener("keydown", keydown);
    dialog.addEventListener("paste", paste);
    return () => {
      dialog.removeEventListener("keydown", keydown);
      dialog.removeEventListener("paste", paste);
    };
  }, [editingTags, editingDetails, pastePhoto]);
  const initial = portrait.displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("");
  const photo = portrait.thumbnailPath;
  if (editingDetails)
    return (
      <PortraitDialog
        portrait={portrait}
        sections={sections}
        sectionId={portrait.sectionId}
        tags={availableTags}
        onSaved={onSaved}
        onClose={() => setEditingDetails(false)}
      />
    );
  if (editingTags)
    return (
      <TagAssignment
        portraitIds={[portrait.id]}
        initial={portrait.tagIds ?? []}
        tags={availableTags}
        onSaved={onSaved}
        onClose={() => setEditingTags(false)}
      />
    );
  const collections = (
    <section className="profile-tags" aria-label="Profile collections">
      <h4>
        Collections <span>{tags.length}</span>
      </h4>
      <button
        className="profile-add-tags"
        disabled={savingPhoto}
        onClick={() => setEditingTags(true)}
      >
        + Add Collections
      </button>
      {tags.length ? (
        <>
          <p>Explore the collections this person belongs to.</p>
          <div className="profile-tag-list">
            {tags.map((tag) => (
              <button
                key={tag.id}
                style={themeStyle(resolveTheme(tag, presets).values)}
                onClick={() => onTag(tag.id)}
                aria-label={`Open ${tag.name} collection`}
              >
                <span>{tag.name}</span>
                <span aria-hidden="true">↗</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <p>No collections assigned yet.</p>
      )}
    </section>
  );
  return (
    <Modal
      title="Portrait profile"
      className="portrait-profile"
      onClose={onClose}
    >
      <div className="profile-layout">
        <div className="profile-photo-panel">
          <div
            className="profile-photo"
            ref={photoRef}
            tabIndex={0}
            role="region"
            aria-label="Profile photo"
            aria-busy={savingPhoto}
            onClick={() => photoRef.current?.focus({ preventScroll: true })}
          >
            {photo && photo !== broken ? (
              <img
                src={convertFileSrc(photo)}
                alt={`Portrait of ${portrait.displayName}`}
                title="Drag to copy this photo into Explorer or another app"
                draggable
                onDragStart={(event) => {
                  event.preventDefault();
                  void dragOut([{ id: portrait.id, path: photo }]);
                }}
                onError={() => setBroken(photo)}
              />
            ) : (
              <div
                className="profile-placeholder"
                role="img"
                aria-label={`No photo for ${portrait.displayName}`}
              >
                <span>{initial}</span>
                <small>No photo yet</small>
              </div>
            )}
          </div>
          <div className="profile-photo-tools">
            <button
              type="button"
              disabled={savingPhoto}
              onClick={() => void pastePhoto()}
            >
              {savingPhoto ? "Saving photo…" : "Paste photo"}
            </button>
            <span>Copy a picture, then Ctrl+V</span>
          </div>
          {photoMessage && (
            <p
              className={`profile-photo-message ${photoMessage.kind === "alert" ? "error" : ""}`}
              role={photoMessage.kind}
            >
              {photoMessage.text}
            </p>
          )}
        </div>
        <div className="profile-details">
          <span className="profile-eyebrow">
            {section?.name ?? "Your catalogue"}
          </span>
          <h3 className="profile-name">{portrait.displayName}</h3>
          <section className="profile-group" aria-label="Portrait notes">
            <h4>Notes</h4>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {portrait.notes || "No notes yet."}
            </p>
            <button
              disabled={savingPhoto}
              onClick={() => setEditingDetails(true)}
            >
              Edit details
            </button>
          </section>
          <ProfileFields id={portrait.id} />
          <ProfileExtras portrait={portrait} />
          {onOpenRecord ? (
            <ProfileUsedIn portrait={portrait} onOpen={onOpenRecord}>
              {collections}
            </ProfileUsedIn>
          ) : (
            collections
          )}
        </div>
      </div>
    </Modal>
  );
}
