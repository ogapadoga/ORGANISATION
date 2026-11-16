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
import { ProfileFields } from "../workspace/ProfileFields";

export function PortraitProfile({
  portrait,
  section,
  tags,
  presets,
  availableTags,
  onSaved,
  onReview,
  onClose,
  onTag,
}: {
  portrait: Portrait;
  section?: Section;
  tags: Tag[];
  presets: ThemePreset[];
  availableTags: Tag[];
  onSaved: () => Promise<unknown>;
  onReview?: () => void;
  onClose: () => void;
  onTag: (id: string) => void;
}) {
  const [broken, setBroken] = useState<string | null>(null);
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
            text: `Photo saved. Close and reopen the profile to refresh it. ${String(error)}`,
          });
      }
    } catch (error) {
      if (mounted.current)
        setPhotoMessage({
          kind: "alert",
          text: `Photo not changed. Copy a picture or screenshot and try again. ${String(error)}`,
        });
    } finally {
      pending.current = false;
      if (mounted.current) setSavingPhoto(false);
    }
  }, [portrait.id, portrait.displayName, onSaved]);
  useEffect(() => {
    if (editingTags) return;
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
  }, [editingTags, pastePhoto]);
  const initial = portrait.displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("");
  const photo = portrait.thumbnailPath;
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
                draggable={false}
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
            {onReview && (
              <button type="button" disabled={savingPhoto} onClick={onReview}>
                Review photo
              </button>
            )}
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
          <ProfileFields id={portrait.id} />
          <ProfileExtras portrait={portrait} />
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
        </div>
      </div>
      <div className="profile-footer">
        <span>One portrait. Every collection.</span>
        <button className="primary" onClick={onClose}>
          Close profile
        </button>
      </div>
    </Modal>
  );
}
