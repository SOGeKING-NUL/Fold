# Fold web design

One idea: **a till receipt that folds.** Everything you spend gets printed on it, it sorts itself, and at the end it folds into a paper boat.

## Surfaces
- **Paper** (`bg-paper`, `text-ink`): landing hero, login, sign-up.
- **Night** (`bg-night`, `text-cream`): the lower half of the landing page and the whole signed-in app. Raised panels are `bg-night-raised` with a `border-night-line` hairline.
- **Dusk** (`AppSky`): the gradient behind every signed-in page. Each page has its own horizon and glow colour, mixed into night so cream text stays readable. Controls that sit straight on it need `bg-night`. Drawn waves close the page, so give `main` `pb-36`.
- **Receipt** (`bg-receipt`, `text-ink`, `font-mono`): only for things that really are a receipt or a ledger line. Torn zigzag ends, no rounded corners.

## Colour
Tokens live in `src/app/globals.css`. Never hard-code a hex in a component.
- Primary button: on paper, `bg-ink text-cream`. On night, `bg-mustard text-ink`.
- Tomato is for over-budget and destructive, leaf for income and under-budget. On night use the `-lift` versions for text.
- Mustard, tomato, leaf and periwinkle as large flat areas belong to the illustrations.
- The budget glass and its status line are chai, not leaf: `--chai` under 80%, `--chai-kadak` (`-lift` for text) from 80%, tomato once over.

## Type
- Anek Latin and Anek Devanagari (Ek Type) for everything. Big headings use the `display` class: heavy and wide.
- JetBrains Mono only on receipts and for ledger amounts. Add `tnum` to any number that sits in a column.
- Sentence case. No all-caps labels outside receipts, no small tracked-out kickers above headings.

## Illustration
Thick, slightly wobbly navy ink outlines, flat gouache fill with grain, a few short ink detail strokes, one or two white highlights. A rough navy brush block may sit behind a group.
- Three painted pieces: `public/art/auto.webp`, `chai.webp`, `shoe.webp`.
- The rest are SVG in `src/components/art`, drawn to match and split into named parts so they can move.
- Original drawings only. No brand logos.
- In the app the same objects are small stickers: `<Emote>`, with `categoryEmote` and `accountEmote` for which goes with what. They are decoration, so a name always sits next to them.
- On night, objects need a cream sticker edge or the navy outline disappears.

## Motion
House rules are in the `ui-craft` skill. Here:
- Scroll drives the landing story. Every scene is a tall section with a sticky stage, and progress runs both ways.
- Animate `transform`, `opacity`, `clip-path` only.
- Paper behaves like paper: it creases along straight lines, swings from the crease and settles. It never blurs or glows.
- Reduced motion: no sticky scenes and no travel. Each scene shows its finished state as a normal section.

## Copy
Short, spoken, a bit cheeky, some Hinglish. Say only what the product does. No claims about privacy, security or accuracy.
