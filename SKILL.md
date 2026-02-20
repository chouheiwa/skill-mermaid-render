---
name: mermaid-render
description: |
  Render Mermaid diagrams as hand-drawn style SVG/PNG/PDF using svg2roughjs
  (same approach as Mermaid Live Editor).
  Supports all Mermaid diagram types, custom themes, CJK text optimization,
  pencil filter, Markdown input, and more.

  Use this skill when:
  1. User asks to "render a hand-drawn diagram" or provides .mmd files
  2. User asks to "create a flowchart/sequence/state diagram" in hand-drawn style
  3. User needs to "batch process multiple diagrams" into hand-drawn style
  4. User mentions "sketch", "hand-drawn", or "rough" style diagrams
  5. User provides a Markdown file and needs to extract and render mermaid diagrams from it
---

# Mermaid Render

Render Mermaid diagrams as hand-drawn (sketch) style SVG/PNG/PDF. Uses Puppeteer + svg2roughjs, identical to Mermaid Live Editor's hand-drawn mode.

## Quick Start

### Render a single diagram

```bash
node scripts/render.mjs \
  --input diagram.mmd \
  --output diagram.svg
```

### Output as PNG (high resolution)

```bash
node scripts/render.mjs \
  --input diagram.mmd \
  --output diagram.png \
  --scale 2
```

### Output as PDF

```bash
node scripts/render.mjs \
  --input diagram.mmd \
  --output diagram.pdf \
  --pdf-fit
```

### Extract and render from Markdown

```bash
node scripts/render.mjs \
  --input document.md \
  --output ./output-dir
```

### Batch render

```bash
node scripts/batch.mjs \
  --input-dir ./diagrams \
  --output-dir ./output
```

---

## Workflow

**Step 1: What does the user want?**
- **Render existing Mermaid code** → Save as .mmd file, use render.mjs
- **Extract diagrams from Markdown** → Pass .md file directly
- **Create a new diagram** → Refer to templates in assets/example_diagrams/
- **Batch process** → Use batch.mjs

**Step 2: Choose output format**
- `svg` — Vector, ideal for web and docs (default)
- `png` — Bitmap, ideal for embedding and sharing (use --scale for resolution)
- `pdf` — Ideal for printing (use --pdf-fit for auto-sizing)

**Step 3: Choose theme**
- `default` — Mermaid default theme
- `neutral` — Neutral tones, good for documentation
- `dark` — Dark theme
- `forest` — Green theme

**Step 4: Render**
```bash
node scripts/render.mjs -i input.mmd -o output.svg --theme neutral
```

---

## Options

### render.mjs

| Option | Description | Default |
|--------|-------------|---------|
| `-i, --input` | Input file (.mmd or .md) | required |
| `-o, --output` | Output file (.svg/.png/.pdf) | required |
| `-e, --format` | Output format: svg, png, pdf | inferred from extension |
| `-t, --theme` | Mermaid theme | `default` |
| `--bg` | Background color | `transparent` |
| `-w, --width` | Page width | `800` |
| `-H, --height` | Page height | `600` |
| `-s, --scale` | Scale factor (affects PNG resolution) | `1` |
| `-c, --config` | Mermaid JSON config file | none |
| `-C, --css` | Custom CSS file | none |
| `--pdf-fit` | Fit PDF to diagram size | off |
| `--icon-packs` | Icon packs, comma-separated | none |
| `--font` | Font family (set to `null` for original) | `Comic Sans MS, cursive` |
| `--pencil-filter` | Enable pencil filter effect | off |
| `--no-randomize` | Disable randomization (consistent output) | randomized |
| `--seed` | Random seed | none |
| `--roughness` | Roughness | rough.js default |
| `--bowing` | Bowing | rough.js default |
| `--no-handdrawn` | Skip hand-drawn conversion, raw mmdc output | off |

### batch.mjs

| Option | Description | Default |
|--------|-------------|---------|
| `-i, --input-dir` | Input directory | required |
| `-o, --output-dir` | Output directory | required |
| `-e, --format` | Output format: svg, png, pdf | `svg` |
| `-t, --theme` | Mermaid theme | `default` |
| `--bg` | Background color | `transparent` |
| `-s, --scale` | Scale factor (affects PNG resolution) | `1` |
| `--font` | Font family | `Comic Sans MS, cursive` |
| `--pencil-filter` | Enable pencil filter effect | off |
| `--no-randomize` | Disable randomization | randomized |
| `--seed` | Random seed | none |
| `--roughness` | Roughness | rough.js default |
| `--bowing` | Bowing | rough.js default |
| `--no-handdrawn` | Skip hand-drawn conversion | off |
| `--concurrency` | Max parallel renders | `3` |

---

## Examples

### Flowchart

```bash
node scripts/render.mjs \
  --input assets/example_diagrams/flowchart.mmd \
  --output flowchart.svg
```

### Sequence diagram (high-res PNG)

```bash
node scripts/render.mjs \
  --input assets/example_diagrams/sequence.mmd \
  --output sequence.png \
  --scale 2 --theme neutral
```

### State diagram (auto-fit PDF)

```bash
node scripts/render.mjs \
  --input assets/example_diagrams/state.mmd \
  --output state.pdf \
  --pdf-fit --theme dark
```

### Extract all diagrams from Markdown

```bash
# Single code block → single output file
node scripts/render.mjs -i doc.md -o diagram.svg

# Multiple code blocks → output to directory (auto-named doc-1.svg, doc-2.svg, ...)
node scripts/render.mjs -i doc.md -o ./output-dir
```

### Custom Mermaid config

```bash
# config.json: { "theme": "neutral", "flowchart": { "curve": "basis" } }
node scripts/render.mjs \
  --input diagram.mmd \
  --output diagram.svg \
  --config config.json
```

### Custom CSS

```bash
node scripts/render.mjs \
  --input diagram.mmd \
  --output diagram.svg \
  --css custom.css
```

### Icon packs

```bash
node scripts/render.mjs \
  --input diagram.mmd \
  --output diagram.svg \
  --icon-packs @iconify-json/logos
```

### Reproducible output (fixed seed)

```bash
node scripts/render.mjs \
  --input diagram.mmd \
  --output diagram.svg \
  --seed 42 --no-randomize
```

### Pencil effect

```bash
node scripts/render.mjs \
  --input diagram.mmd \
  --output diagram.svg \
  --pencil-filter
```

### Skip hand-drawn (raw Mermaid output)

```bash
node scripts/render.mjs \
  --input diagram.mmd \
  --output diagram.png \
  --no-handdrawn --scale 2
```

---

## Creating diagrams from user requirements

**Step 1: Identify diagram type**
- Process / workflow → `graph TD` or `flowchart LR`
- API / interaction → `sequenceDiagram`
- State / lifecycle → `stateDiagram-v2`
- Object model → `classDiagram`
- Database → `erDiagram`

**Step 2: Create .mmd file**
Refer to templates in `assets/example_diagrams/`.

**Step 3: Render and iterate**
```bash
node scripts/render.mjs -i diagram.mmd -o preview.svg
# Edit diagram.mmd based on feedback, re-render
```

---

## Features

- Identical to Mermaid Live Editor hand-drawn mode (svg2roughjs)
- Output SVG / PNG / PDF
- Markdown input support (auto-extracts mermaid code blocks)
- CJK (Chinese/Japanese/Korean) text auto-optimization
- All Mermaid diagram types supported
- Custom node colors (style directives) preserved
- Custom Mermaid config and CSS
- Icon pack support (Iconify)
- Pencil filter effect
- Reproducible output (seed parameter)
- Optional bypass of hand-drawn conversion (--no-handdrawn)

## Dependencies

- Node.js 18+
- puppeteer, svg2roughjs, and @mermaid-js/mermaid-cli (all installed via `npm install`)

## Troubleshooting

### mmdc not found
```
❌ @mermaid-js/mermaid-cli not found
```
**Fix:** `npm install`

### puppeteer install fails
Puppeteer needs to download Chromium. Ensure network access. Manual install:
```bash
cd /path/to/skill && npm install
```

### Mermaid syntax errors
Validate syntax at https://mermaid.live/ before rendering.

---

## File structure

### scripts/
- `render.mjs` — Single-file renderer (SVG/PNG/PDF, Markdown input)
- `batch.mjs` — Batch renderer

### assets/
- `example_diagrams/flowchart.mmd` — Flowchart template
- `example_diagrams/sequence.mmd` — Sequence diagram template
- `example_diagrams/state.mmd` — State diagram template
