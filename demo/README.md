# 100 portrait placeholders

This fixture contains 100 local JPEG profile-photo placeholders and fictional names, prepared for the user-requested demo catalogue. It is distributed across Blush (34), Powder (33), and Cream (33).

Photo source: [Random User Generator profile photos](https://randomuser.me/photos). Its [copyright notice](https://randomuser.me/#copyright) attributes the photos to the authorized section of UI Faces. These are demo photo placeholders, not generated likenesses. The invented names do not identify the people pictured.

`manifest.json` records each source URL and local file. These URLs are provenance only: the application renders its own local thumbnail copies and does not request the source URLs at runtime. The manifest and all 100 JPEGs are embedded in the release executable at compile time; the executable does not need this repository or a network connection to display them.

On its first launch with this build, the release app initializes an empty catalogue with the 100 examples and a compact 72 px density. Existing nonempty catalogues are left intact. A persistent initialization marker is committed in the same SQLite transaction, so future launches never restore deleted demo cards, even after all cards have been deleted. No linked folder is assigned or changed.

The older manual tool, `node scripts/import-demo.mjs`, can explicitly append examples to an existing catalogue with ORGANISATION closed. Repeating that explicit import skips existing demo markers. Existing cards, section settings, and linked folders are preserved. Imported cards can be renamed, relinked, replaced, moved or deleted normally.

Add `--compact` to select the 72 px thumbnail density, matching the reference's closely spaced portrait grid. This is the density used for the delivered demo collection; the normal slider can change it at any time.

`node scripts/prepare-demo.mjs` is an optional build-time downloader for restoring missing fixture assets; importing the checked-in assets works offline.
