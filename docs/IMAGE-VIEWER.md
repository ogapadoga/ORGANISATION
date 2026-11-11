# Image Viewer

Open **Image Viewer** in V2's sidebar, run **Open Image Viewer.cmd**, or open a JPG, JPEG, PNG or WebP with **ORGANISATION V2 Image Viewer** from Windows Explorer.

The dark folder browser has an editable address, clickable breadcrumbs, recent folders, a folder navigator, search and adjustable thumbnails. The file passed by Explorer is selected. Double-click a JPG, JPEG, PNG, WebP or PSD thumbnail, or press Enter, to open it fullscreen on black. Double-click again or press Escape to return to the browser. Use the mouse wheel or Left/Right to browse pictures, and Ctrl+wheel, +/− or the right-click menu to zoom. PSD viewing uses the saved composite or the embedded thumbnail when only that preview is readable. PSD zoom uses the available preview pixels.

Inside the existing **Review photo** screen, double-click the photo to enter black fullscreen. Escape returns to review and restores the previous fullscreen state. A second Escape closes review through its existing restoration flow.

## Windows Explorer setup

The installer advertises support for JPG, JPEG, PNG and WebP. For the portable release, run **Register Image Viewer.cmd** from the workspace to register the current executable with Open with and Windows Default apps. Windows retains your chosen default image application.

To make double-click open this viewer, right-click a JPG in Explorer → **Open with** → **Choose another app** → **ORGANISATION V2 Image Viewer** → **Always**. If Windows lists the executable as ORGANISATION V2, choose that entry. Repeat for other extensions if desired. Moving the portable executable requires running registration again. Alternatively, select the executable using **Choose an app on your PC**.

## Delete a picture

Select up to 48 visible pictures and click **Delete** or press the **Delete** key. In fullscreen, Delete applies to the displayed picture. Pictures go directly to the Windows Recycle Bin. To bring them back, restore them there and refresh the folder.

After deleting one picture, the viewer advances to the next available picture. Deleting the final fullscreen picture returns to the folder browser. Search remains in effect. Delete in a text input edits text. The viewer recycles supported pictures, including PSDs.

## Copy and paste files

Select thumbnail files and press **Ctrl+C**, then open the destination folder and press **Ctrl+V**. Copy skips folders and hidden selections and reports how many items were skipped. If Copy is still processing, Ctrl+V queues one paste. The viewer reports where the paste completed and refreshes the destination when it is still open. Existing filenames get a unique copy suffix.

The viewer obtains a single-use token for the selected file and listing generation before recycling it. The backend checks the file identity, timestamps and length again before acting. A stale listing, changed file or failed Recycle Bin operation reports an error. The viewer uses Windows IFileOperation to recycle files and protects V1 project files and V1/V2 application storage.

## Storage and limits

Viewer mode runs independently of the catalogue, including while the catalogue is already open. Browsing is read-only. Delete moves pictures to the Recycle Bin and Paste creates copies. The viewer uses the separate application identity `com.local.organisation.v2.viewer` for its WebView profile. Disposable verification builds keep their viewer profile under their configured test directory.

Native previews use the shared bounded CPU executor and memory admission system. The current page streams thumbnails to the grid as each preview finishes. The viewer keeps previews in memory for the page and uses a bounded SQLite thumbnail cache across visits. Starting a folder change cancels queued previews for the previous folder. A decode that has already started can finish its current decode step, then stops before further processing or delivery. Failed navigation lets previews for the current folder resume. Supported images are at most 32 MiB and 8192 × 8192 pixels; each folder can contain at most 10,000 entries. EPS and other unsupported files appear as labelled tiles and are not executed or decoded. Links are skipped during listing. Refresh the folder after external changes. Animated image playback, RAW, GIF, TIFF, SVG and EPS rendering are outside this upgrade.

The viewer exposes only its own listing, folder navigation, thumbnail and image commands. Frontend image requests use current-listing IDs and a generation token; stale IDs are rejected. Files are validated before granting their asset URL to the window. No broad filesystem plugin permission is added.

## Reduced-resolution decoding and fullscreen previews (0.3.21)

For supported JPEGs, the built-in Windows JPEG codec decodes at 1/8, 1/4 or 1/2 resolution before the final thumbnail resize. The fullscreen viewer requests a preview for the display's pixel dimensions, capped at 2560 × 1600. JPEG previews use native scaling and encoding, with EXIF orientation and an embedded ICC profile carried through when supported. Supported still PNG/WebP previews retain alpha. Formats without native downscaling can require a full source decode to build a smaller preview. The viewer falls back to the original when no suitable preview can be made, including animated input and unusually large encoded previews.

Fullscreen preloads the neighboring images in the current direction first and retains up to 48 MiB of estimated decoded neighbor pixels. Navigation shares a request with an in-progress preload. Fit uses the screen preview. Zoom keeps that preview visible while the original decodes, then switches to original pixels.

### Windows comparison

Both binaries are optimized 0.3.21 builds with the same disposable viewer configuration. Each build ran three uncached grid sessions over byte-identical copies of 12 JPEGs (six at 3600 × 2400 and six at 6000 × 4000). Three separate fullscreen sessions each opened six 6000 × 4000 JPEGs, with about 260 ms between transitions. Timing starts when the folder or photo action is issued and stops when the decoded image is available in a grid or fullscreen animation frame.

| Median measurement | Before | After |
| --- | ---: | ---: |
| First uncached grid thumbnail | 211 ms | 81 ms |
| All 12 uncached grid thumbnails | 442 ms | 121 ms |
| First fullscreen image | 138 ms | 133 ms |
| Subsequent fullscreen image (15 transitions per build) | 106 ms | 12 ms |
| Peak private memory, grid | 915 MiB | 356 MiB |
| Peak private memory, fullscreen | 682 MiB | 462 MiB |
| Peak aggregate working set, grid | 794 MiB | 468 MiB |
| Peak aggregate working set, fullscreen | 559 MiB | 490 MiB |

Memory is the median of the sampled peak for each scenario across the viewer and its WebView2 descendants. The helper samples Windows process counters at roughly 20 ms intervals plus query overhead. Aggregate working set may count shared pages more than once. Fullscreen memory sampling ends before the separate zoom check. On this display, the updated build rendered 2400 × 1600 previews at Fit and the 6000 × 4000 original on zoom. The performance figures apply to these JPEG fixtures and this browsing pace.

Raw data is in [before.json](../evidence/image-viewer/screen-previews-2026-11-06/before.json) and [after.json](../evidence/image-viewer/screen-previews-2026-11-06/after.json). The first encoding attempt was also measured and superseded after it increased fullscreen latency. The benchmark harness is at `.tools/benchmark-screen-previews.mjs` and uses `.tools/measure-viewer-memory.py` to sample memory. Run against verification builds with disposable storage. [Windows native scaling documentation](https://learn.microsoft.com/en-us/windows/win32/wic/-wic-imp-iwicbitmapsourcetransform)

Validation passed for all 290 frontend tests (six workers and a 20-second per-test timeout), lint and formatting, 10 focused Rust viewer tests, and the native WebView2 preview and zoom benchmark. The separately built production executable has the same source fingerprint as the final benchmark build. It is at `artifacts/screen-previews-2026-11-06/ORGANISATION V2.exe`.

## Progressive preview performance

Measured on Windows with release builds of 0.3.20 and disposable viewer storage. Five fresh folders per build each contained byte-identical copies of 48 synthetic JPEGs (42 at 3600 × 2400 and six at 6000 × 4000). The same folders were then revisited for five warm runs. The grid test measured from submitting the folder address to the animation frame on which the first or last thumbnail had decoded.

| Measurement | Before | After |
| --- | ---: | ---: |
| First thumbnail, cold median | 445 ms | 132 ms |
| All 48 thumbnails, cold median | 445 ms | 398 ms |
| All 48 thumbnails, warm median | 31 ms | 32 ms |

A separate native-command check started 48 cold previews, switched folders after a requested 35 ms delay, and asked for the four destination thumbnails. The destination batch finished in 360 ms before and 108 ms after. The obsolete request returned 48 previews before and zero after. This is a single cancellation run. The grid timings are five-run medians on this machine.

Raw measurements are in [before.json](../evidence/image-viewer/progressive-previews/before.json) and [after.json](../evidence/image-viewer/progressive-previews/after.json). The benchmark harness is at `.tools/benchmark-progressive-previews.mjs`. Run it with a verification build configured for disposable storage.
