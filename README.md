# Mermaid Render

Render Mermaid diagrams as hand-drawn (sketch) style SVG/PNG/PDF.

Uses Puppeteer + svg2roughjs, identical to [Mermaid Live Editor](https://mermaid.live/)'s hand-drawn mode.

## Features

- Identical to Mermaid Live Editor hand-drawn mode (svg2roughjs)
- Output SVG / PNG / PDF
- Markdown input (auto-extracts mermaid code blocks)
- CJK (Chinese/Japanese/Korean) text auto-optimization
- All Mermaid diagram types with custom colors
- Custom Mermaid config, CSS, and icon packs
- Pencil filter, reproducible output, and more

## Install

```bash
npm install
```

## Usage

### Hand-drawn SVG

```bash
node scripts/render.mjs -i diagram.mmd -o diagram.svg
```

### Hand-drawn PNG (2x resolution)

```bash
node scripts/render.mjs -i diagram.mmd -o diagram.png --scale 2
```

### Hand-drawn PDF

```bash
node scripts/render.mjs -i diagram.mmd -o diagram.pdf --pdf-fit
```

### Extract and render from Markdown

```bash
node scripts/render.mjs -i document.md -o ./output-dir
```

### Batch render

```bash
node scripts/batch.mjs -i ./diagrams -o ./output
```

### More options

```bash
node scripts/render.mjs --help
```

## Dependencies

- Node.js 18+

## License

MIT
