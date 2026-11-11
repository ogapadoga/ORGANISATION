# Project Specification

## Product name

**ORGANISATION**

Working application identifier: `com.local.organisation`

## Product statement

ORGANISATION is a local Windows desktop portrait catalogue and folder launcher. It displays a large collection of portrait thumbnails in colour-coded editorial sections. Each portrait can link to a real folder on the user's computer.

The visual reference is `reference/organisation-reference.png`.

## MVP features

### Sections
- Three default sections.
- Default names:
  1. Blush
  2. Powder
  3. Cream
- Section names and colours should be editable in Settings.
- Primary screen displays the three configured sections side by side.
- Each section scrolls independently.
- Portraits can be moved between sections.

### View modes
- `ALL`: three columns visible.
- `FOCUS`: one selected section expands across the available content width.
- Switching modes must preserve scroll state per section where reasonably possible.

### Portrait record
Required:
- ID
- display name
- section
- thumbnail
- linked folder path
- sort order
- created/updated timestamps

Optional but implemented in MVP:
- notes
- last-opened timestamp
- folder status

### Portrait actions
- Add portrait.
- Edit portrait.
- Delete card.
- Replace thumbnail.
- Link folder.
- Relink folder.
- Open folder.
- Copy folder path.
- Move to another section.
- Reorder.
- Context menu.
- Search.

### Folder linking
A card stores the linked folder path as metadata. It does not “own” that folder.

Open behavior:
- double-click portrait -> open linked folder;
- folder button -> open linked folder;
- if missing -> do not throw/crash; show unavailable state and offer relink;
- if not linked -> offer link folder.

### Thumbnail behavior
The selected thumbnail image should be copied into app-owned storage and referenced by the database. The original chosen image must not be altered.

Allowed initial formats:
- JPEG/JPG
- PNG
- WebP
- AVIF if supported reliably by the chosen image path

If image decoding fails, show a graceful error and keep the previous thumbnail.

### Search
Search at minimum:
- display name
- notes

Search should work across all sections. In `ALL` view, filter cards in place. In focus view, search within the focused section unless the UX clearly offers “all sections.”

### Density
A compact portrait-size slider should control card width within a practical range, e.g. 72–160 CSS pixels.

Persist the selected size.

### Settings
MVP settings:
- rename sections;
- edit section colours;
- portrait thumbnail size;
- restore default colours;
- optional “show folder icon” toggle.

## Non-goals for MVP

Do not add:
- cloud synchronization;
- accounts/login;
- facial recognition;
- automatic ethnicity/gender classification;
- image editing;
- remote URLs as portrait sources;
- social features;
- automatic moving/deleting/renaming of folders;
- arbitrary file browser inside the app;
- plugin marketplace;
- themes beyond the supplied pastel direction.

## Failure behavior

The app must remain usable when:
- a linked external drive is disconnected;
- a folder has been renamed outside the app;
- a thumbnail file is corrupt;
- a linked folder path contains Unicode;
- a database record has no thumbnail;
- a card has no linked folder.

No such condition should cause startup failure.
