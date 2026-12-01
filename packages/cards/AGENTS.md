# packages/cards

- The deck index (0–77) is append-only. Reordering or inserting a card silently remaps names
  to artwork and corrupts every `cardIndex` already persisted in reading history. The four
  places that must stay aligned are in `README.md` → "Deck index ordering".
- `src/cards/` is generated SVGR output, committed. Change artwork by regenerating
  (`yarn workspace @simpletarot/cards generate:cards`, which needs the private SVG sources via
  `CARD_SVG_SOURCE_DIR`), and leave the generated files unedited.
- `useSvgCards` is a pure index lookup, not a React hook despite its `use` prefix: call it
  anywhere.
