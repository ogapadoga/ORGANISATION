# UX / Visual Specification

## Reference

`reference/organisation-reference.png` is the strongest visual reference.

The desired character is:
- fashion/editorial;
- airy;
- restrained;
- feminine pastel without becoming childish;
- minimal controls;
- high portrait density;
- elegant typography;
- large negative space above the grids.

## Sampled reference colours

The source image contains these dominant colours:

- Blush pink: `#FAE0EE`
- Powder blue: `#E3EBF1`
- Gold heading: `#C4A85A`

Recommended third section:
- Soft cream: `#F5EEDB`

Supporting:
- Ink: `#171717`
- Muted ink: `#6C6667`
- Fine border: `rgba(30, 28, 29, 0.18)`
- Hover wash: `rgba(255, 255, 255, 0.22)`

Use `starter/design-tokens.css`.

## Typography

Use locally bundled/open-source fonts at build time; do not fetch fonts from the internet at runtime.

Recommended:
- Display heading: **Bodoni Moda** or the closest reliable open-source Didone-style equivalent.
- Portrait names: **Cormorant Garamond**, semibold italic.
- Functional controls: **Segoe UI Variable / Segoe UI**.

If the chosen display font visually diverges from the reference, compare against the screenshot and adjust before completion.

### Heading
- uppercase: `ORGANISATION`
- centered
- gold
- high-contrast serif
- generous letter spacing
- large but not oversized
- preserve the reference's breathing room above the portrait grid

## Window layout

Minimum supported window target: 1180 × 720.
Preferred design target: 1440–1920px wide desktop.

### Top zone
- centered title
- very light toolbar below it
- no thick app bar
- no dark title strip

Toolbar can contain:
- search
- `ALL`
- section focus buttons
- add portrait
- portrait size slider
- settings

Controls should feel visually subordinate to the portraits.

## Three-column mode

Three equal-width section surfaces:
- Blush
- Powder
- Cream

Requirements:
- full-height section background;
- independent vertical scrolling;
- narrow gutters/separators;
- sticky subtle section header allowed;
- portrait grid flows responsively within each column.

Avoid visible heavy card containers around the whole section.

## Focus mode

When a user chooses one section:
- it expands to the content width;
- its portrait grid increases columns automatically;
- background remains the section colour;
- a clear but quiet “All sections” control returns to three-column mode.

## Portrait card

Visual:
- portrait image is dominant;
- almost no card chrome;
- thin border only;
- name centered below;
- folder icon/action can appear persistently at small size or on hover depending on clarity testing;
- selection is subtle but unmistakable;
- missing folder warning should be a small icon/badge, not a large red error block.

Recommended image ratio:
- approximately 4:5 portrait;
- `object-fit: cover`.

### Interactions

Single click:
- select card.

Double click:
- open folder if linked and valid.

Hover:
- subtle lift/border/overlay only;
- show lightweight actions if needed.

Right click menu:
- Open Folder
- Edit
- Replace Thumbnail
- Change / Relink Folder
- Copy Folder Path
- Move to Section
- Delete Card

Delete wording:
- `Delete card`
- supporting text: `This does not delete the linked folder.`

## Add/Edit portrait dialog

Fields:
- Thumbnail
- Name
- Section
- Linked Folder
- Notes

Buttons:
- Cancel
- Save

Folder field:
- path is visible but can truncate in the middle;
- Browse button opens native directory picker.

## Empty states

Empty section:
- keep the pastel surface;
- one quiet message;
- `Add portrait` action.

Missing thumbnail:
- soft placeholder with initials or silhouette shape;
- do not use a generic broken-image icon.

## Motion

Use restrained micro-motion:
- 120–180ms hover/focus transitions;
- 180–240ms section focus expansion;
- respect reduced-motion preference.

Do not use bouncy spring animation in the core portrait grid.
