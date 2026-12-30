# PaceDex interface standard

For owners checking subscription usage and time remaining at a glance. Keep the ring system and calm, direct language.

- System source: the app CSS, ring geometry and widget palette in this repository.
- Canvas `#000000`; ink `#F5F5F7`; secondary text `#8A8A90`; caution `#FF9F0A`; connected `#32D74B`.
- Claude usage: `#A8482C → #D97757 → #F2A27F`. Codex usage: `#3941FF → #7A9DFF → #B1A7FF`. Antigravity usage: `#0F766E → #2BB3A3 → #8CE0D0`, with its name in place of a mark (no official asset is bundled). Unknown time/unused usage `#3A3A3C`. Unavailable neutral `#252528`, `#55555B`, `#8A8A90`.
- Typeface: bundled Geist, system fallbacks. Tabular numeric readings. Existing product spelling and marks remain unchanged.
- Seven ring segments represent days, five bar segments represent hours. Color is usage; white capsule is current time. Missing readings never become zero. Errors, stale readings and expired windows carry words in addition to color.
- App meters use 200–220px rings; the responsive grid wraps complete meters rather than shrinking labels. Phone layout stacks meters. Settings and History use the existing glass dialog style.
- Provider chart colors follow the selected provider. Fixtures must be clearly labeled where shown. Never draw a live percentage for an unavailable integration.
- Ring reset details work with pointer and keyboard. Dialogs contain focus. Reduced motion removes nonessential transitions.
- Code: `public/index.html`, `public/providers.js`, `public/history-view.js`, `public/widget/pacedex.js`. Desktop/mobile sample captures are in `docs/screenshots/`.
