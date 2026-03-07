#!/usr/bin/env node
/**
 * Mermaid Hand-Drawn Renderer
 * Renders Mermaid diagrams as hand-drawn style SVG/PNG/PDF
 *
 * Pipeline:
 * 1. Use @mermaid-js/mermaid-cli (mmdc) to generate a standard SVG
 * 2. Use Puppeteer + svg2roughjs to convert to hand-drawn style in a real browser
 *    (same library and approach as Mermaid Live Editor)
 * 3. For PNG/PDF output, use Puppeteer to export from the hand-drawn SVG
 */
import { spawn } from 'child_process';
import fs from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const skillRoot = path.join(__dirname, '..');
const mmdcBin = path.join(skillRoot, 'node_modules', '.bin', 'mmdc');

// Hand-drawn mode font paths
const FONTS_DIR = path.join(skillRoot, 'assets', 'fonts');
const EXCALIFONT_PATH = path.join(FONTS_DIR, 'Excalifont-Regular.woff2');
const XIAOLAI_PATH = path.join(FONTS_DIR, 'Xiaolai-Regular.ttf');
const DEFAULT_HAND_DRAWN_FONT = 'Excalifont, Xiaolai, cursive';

/** Run a command with spawn (array args, no shell injection). */
function spawnAsync(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'pipe', ...options });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => { stdout += d; });
    child.stderr?.on('data', (d) => { stderr += d; });
    child.on('close', (code) => {
      if (code === 0) return resolve({ stdout, stderr });
      reject(new Error(`Command failed (exit ${code}): ${stderr || stdout}`));
    });
    child.on('error', reject);
  });
}

async function loadPuppeteer() {
  try {
    return (await import('puppeteer')).default;
  } catch (err) {
    if (err.code !== 'ERR_MODULE_NOT_FOUND' && err.code !== 'MODULE_NOT_FOUND') {
      throw err;
    }
  }
  console.error('[puppeteer] Dependency not found, auto-installing...');
  try {
    const { execSync } = await import('child_process');
    execSync('npm install --no-fund --no-audit', {
      cwd: skillRoot, stdio: ['pipe', 'pipe', 'inherit'], timeout: 180000
    });
    console.error('[puppeteer] Installed successfully.\n');
  } catch (e) {
    console.error(`[puppeteer] Auto-install failed: ${e.message}`);
    console.error(`Manual fix: cd ${skillRoot} && npm install`);
    process.exit(1);
  }
  return (await import('puppeteer')).default;
}

/** Build @font-face CSS for Puppeteer pages using file:// URLs. */
function buildFontFaceCSS() {
  const excalifontUrl = pathToFileURL(EXCALIFONT_PATH).href;
  const xiaolaiUrl = pathToFileURL(XIAOLAI_PATH).href;
  return `
    @font-face {
      font-family: 'Excalifont';
      src: url('${excalifontUrl}') format('woff2');
      font-weight: normal;
      font-style: normal;
    }
    @font-face {
      font-family: 'Xiaolai';
      src: url('${xiaolaiUrl}') format('truetype');
      font-weight: normal;
      font-style: normal;
    }`;
}

/** Cache font file buffers (read once, reused across renders). */
let _fontBuffers = null;
async function loadFontBuffers() {
  if (!_fontBuffers) {
    const [excalifont, xiaolai] = await Promise.all([
      fs.readFile(EXCALIFONT_PATH),
      fs.readFile(XIAOLAI_PATH),
    ]);
    _fontBuffers = { excalifont, xiaolai };
  }
  return _fontBuffers;
}

/** Extract unique characters from SVG text content (excluding style/script blocks). */
function extractUniqueChars(svgContent) {
  const cleaned = svgContent
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '');
  const textContent = cleaned.replace(/<[^>]+>/g, '');
  const decoded = textContent
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
  return [...new Set(decoded)].filter(c => c.trim()).join('');
}

/** Build subsetted @font-face CSS for SVG embedding (only glyphs used in the diagram). */
async function buildSubsettedFontStyle(svgContent, fontFamily) {
  if (!fontFamily) return '';

  const needExcalifont = fontFamily.includes('Excalifont');
  const needXiaolai = fontFamily.includes('Xiaolai');
  if (!needExcalifont && !needXiaolai) return '';

  const uniqueChars = extractUniqueChars(svgContent);
  if (!uniqueChars) return '';

  const subsetFont = (await import('subset-font')).default;
  const { excalifont, xiaolai } = await loadFontBuffers();

  const tasks = [];
  if (needExcalifont) tasks.push(subsetFont(excalifont, uniqueChars, { targetFormat: 'woff2' }));
  if (needXiaolai) tasks.push(subsetFont(xiaolai, uniqueChars, { targetFormat: 'woff2' }));

  const results = await Promise.all(tasks);
  let idx = 0;
  let style = '';

  if (needExcalifont) {
    const subset = results[idx++];
    if (subset.length > 0) {
      style += `@font-face{font-family:'Excalifont';src:url(data:font/woff2;base64,${Buffer.from(subset).toString('base64')}) format('woff2');font-weight:normal;font-style:normal;}`;
    }
  }
  if (needXiaolai) {
    const subset = results[idx++];
    if (subset.length > 0) {
      style += `@font-face{font-family:'Xiaolai';src:url(data:font/woff2;base64,${Buffer.from(subset).toString('base64')}) format('woff2');font-weight:normal;font-style:normal;}`;
    }
  }
  return style;
}

const HELP = `Usage: node render.mjs --input <file> --output <file> [options]

Options:
  -i, --input <file>       Input file (.mmd or .md) [required]
  -o, --output <file>      Output file (.svg/.png/.pdf) [required]
  -e, --format <fmt>       Output format: svg, png, pdf (default: inferred from extension)
  -t, --theme <name>       Mermaid theme: default, neutral, dark, forest (default: default)
      --bg <color>         Background color (default: transparent)
  -w, --width <number>     Page width (default: 800)
  -H, --height <number>    Page height (default: 600)
  -s, --scale <number>     Scale factor, affects PNG resolution (default: 1)
  -c, --config <file>      Mermaid JSON config file
  -C, --css <file>         Custom CSS file
      --pdf-fit            Fit PDF to diagram size
      --icon-packs <pkgs>  Icon packs, comma-separated (e.g. @iconify-json/logos)
      --font <name>        Font family (default: 'Excalifont, Xiaolai, cursive', set to null for original)
      --pencil-filter      Enable pencil filter effect
      --randomize          Enable per-element randomization (off by default for consistent hachure)
      --seed <number>      Random seed (for reproducible output)
      --roughness <number>    Roughness (default: rough.js default)
      --bowing <number>       Bowing (default: rough.js default)
      --hachure-gap <number>  Gap between hachure lines in px (default: 4, smaller = denser)
      --fill-weight <number>  Width of hachure lines in px (default: strokeWidth/2)
      --no-handdrawn          Skip hand-drawn conversion, use raw mmdc output only`;

/** Parse and validate a numeric argument. */
function parseNumericArg(value, name, parseFunc = parseInt) {
  const num = parseFunc(value);
  if (Number.isNaN(num)) {
    console.error(`Error: --${name} requires a valid number, got: ${value}`);
    process.exit(1);
  }
  return num;
}

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    input: null, output: null, format: null,
    theme: 'default', background: 'transparent',
    width: 800, height: 600, scale: 1,
    configFile: null, cssFile: null,
    pdfFit: false, iconPacks: [],
    fontFamily: DEFAULT_HAND_DRAWN_FONT,
    pencilFilter: false, randomize: false,
    seed: null, roughness: null, bowing: null,
    hachureGap: null, fillWeight: null,
    noHanddrawn: false,
  };

  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    const val = args[i + 1];
    switch (key) {
      case '--input': case '-i': opts.input = val; i++; break;
      case '--output': case '-o': opts.output = val; i++; break;
      case '--format': case '-e': opts.format = val; i++; break;
      case '--theme': case '-t': opts.theme = val; i++; break;
      case '--background': case '--bg': opts.background = val; i++; break;
      case '--width': case '-w': opts.width = parseNumericArg(val, 'width'); i++; break;
      case '--height': case '-H': opts.height = parseNumericArg(val, 'height'); i++; break;
      case '--scale': case '-s': opts.scale = parseNumericArg(val, 'scale', parseFloat); i++; break;
      case '--config': case '-c': opts.configFile = val; i++; break;
      case '--css': case '-C': opts.cssFile = val; i++; break;
      case '--pdf-fit': opts.pdfFit = true; break;
      case '--icon-packs': opts.iconPacks = val.split(',').map(s => s.trim()); i++; break;
      case '--font-family': case '--font': opts.fontFamily = val === 'null' ? null : val; i++; break;
      case '--pencil-filter': opts.pencilFilter = true; break;
      case '--randomize': opts.randomize = true; break;
      case '--no-randomize': opts.randomize = false; break;
      case '--no-handdrawn': opts.noHanddrawn = true; break;
      case '--seed': opts.seed = parseNumericArg(val, 'seed'); i++; break;
      case '--roughness': opts.roughness = parseNumericArg(val, 'roughness', parseFloat); i++; break;
      case '--bowing': opts.bowing = parseNumericArg(val, 'bowing', parseFloat); i++; break;
      case '--hachure-gap': opts.hachureGap = parseNumericArg(val, 'hachure-gap', parseFloat); i++; break;
      case '--fill-weight': opts.fillWeight = parseNumericArg(val, 'fill-weight', parseFloat); i++; break;
      case '--help': case '-h': console.log(HELP); process.exit(0);
    }
  }

  if (!opts.input) { console.error('Error: --input is required. Use --help for usage.'); process.exit(1); }
  if (!existsSync(opts.input)) { console.error(`Error: Input file not found: ${opts.input}`); process.exit(1); }
  if (!opts.output) { console.error('Error: --output is required. Use --help for usage.'); process.exit(1); }

  // Infer output format from extension
  if (!opts.format) {
    const ext = path.extname(opts.output).toLowerCase().slice(1);
    opts.format = ['svg', 'png', 'pdf'].includes(ext) ? ext : 'svg';
  }
  return opts;
}

async function ensureTempDir() {
  const tempDir = path.join(skillRoot, '.temp');
  try { await fs.access(tempDir); } catch { await fs.mkdir(tempDir, { recursive: true }); }
  return tempDir;
}

async function checkMermaidCli() {
  try {
    const { stdout } = await spawnAsync(mmdcBin, ['--version']);
    console.log(`✅ mermaid-cli version: ${stdout.trim()}`);
    return true;
  } catch {
    console.error('❌ @mermaid-js/mermaid-cli not found');
    console.error('Please run: npm install');
    return false;
  }
}

/**
 * Extract all mermaid code blocks from a Markdown file.
 * Supports ```mermaid ... ``` and :::mermaid ... ::: formats.
 */
function extractMermaidFromMarkdown(mdContent) {
  const blocks = [];
  const fenceRe = /```mermaid\s*\n([\s\S]*?)```/gi;
  let m;
  while ((m = fenceRe.exec(mdContent)) !== null) {
    blocks.push(m[1].trim());
  }
  const colonRe = /:::mermaid\s*\n([\s\S]*?):::/gi;
  while ((m = colonRe.exec(mdContent)) !== null) {
    blocks.push(m[1].trim());
  }
  return blocks;
}

/** Build the mmdc argument array (safe from shell injection). */
function buildMmdcArgs(inputFile, outputFile, opts) {
  const args = [
    '-i', inputFile,
    '-o', outputFile,
    '-b', opts.background,
  ];
  // Don't force width/height for SVG generation - let Mermaid auto-size
  // Width/height will be used later for PNG/PDF export viewport
  if (opts.pdfFit) args.push('-f');
  for (const pack of opts.iconPacks) {
    args.push('--iconPacks', pack);
  }
  return args;
}

/** Generate a standard SVG using mmdc. */
async function generateStandardSvg(inputFile, tempSvgFile, opts) {
  const tempDir = path.dirname(tempSvgFile);

  let mermaidConfig = { theme: opts.theme, flowchart: { useMaxWidth: true, htmlLabels: true } };

  // When hand-drawn mode with custom fonts, set font in Mermaid config for correct text layout
  if (!opts.noHanddrawn && opts.fontFamily) {
    mermaidConfig.themeVariables = { fontFamily: opts.fontFamily };
  }

  // Merge user-provided config file if present
  if (opts.configFile && existsSync(opts.configFile)) {
    const userConfig = JSON.parse(await fs.readFile(opts.configFile, 'utf-8'));
    mermaidConfig = { ...mermaidConfig, ...userConfig };
    if (userConfig.theme) mermaidConfig.theme = userConfig.theme;
  }

  const configFile = path.join(tempDir, `mermaid-config-${Date.now()}.json`);
  await fs.writeFile(configFile, JSON.stringify(mermaidConfig, null, 2));

  const args = buildMmdcArgs(inputFile, tempSvgFile, opts);
  args.push('-c', configFile);

  if (opts.cssFile && existsSync(opts.cssFile)) {
    args.push('-C', opts.cssFile);
  }

  try {
    await spawnAsync(mmdcBin, args);
  } catch (error) {
    throw new Error(`SVG generation failed: ${error.message}`);
  } finally {
    try { await fs.unlink(configFile); } catch {}
  }
}

/** Convert SVG to hand-drawn style using Puppeteer + svg2roughjs (accepts browser instance). */
async function convertToHandDrawn(browser, svgFile, outputFile, options) {
  const svgContent = await fs.readFile(svgFile, 'utf-8');
  const svg2roughjsPath = path.resolve(skillRoot, 'node_modules/svg2roughjs/dist/svg2roughjs.umd.js');
  const svg2roughjsCode = await fs.readFile(svg2roughjsPath, 'utf-8');

  const fontFaceCSS = buildFontFaceCSS();
  const tempDir = path.join(skillRoot, '.temp');
  const tempHtmlFile = path.join(tempDir, `convert-page-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.html`);
  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${fontFaceCSS}</style></head>
<body>
  <div id="container"></div>
  <script>${svg2roughjsCode}<\/script>
</body></html>`;
  await fs.writeFile(tempHtmlFile, html, 'utf-8');

  const page = await browser.newPage();
  try {
    await page.goto(pathToFileURL(tempHtmlFile).href, { waitUntil: 'domcontentloaded' });
    // Force-load all declared fonts (not just on-demand) for correct text measurement
    await page.evaluate(async () => {
      const loads = [];
      for (const face of document.fonts) { loads.push(face.load()); }
      await Promise.all(loads);
    });

    const result = await page.evaluate(async (svgStr, opts) => {
      const { Svg2Roughjs } = window.svg2roughjs;
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgStr, 'image/svg+xml');
      const svgElement = doc.documentElement;
      const container = document.getElementById('container');
      container.appendChild(svgElement);

      const converter = new Svg2Roughjs('#container');
      converter.svg = svgElement;
      if (opts.fontFamily !== null) converter.fontFamily = opts.fontFamily;
      if (opts.pencilFilter) converter.pencilFilter = true;
      converter.randomize = opts.randomize;
      if (opts.seed !== null) converter.seed = opts.seed;
      if (opts.roughConfig && Object.keys(opts.roughConfig).length > 0) {
        converter.roughConfig = opts.roughConfig;
      }

      await converter.sketch();
      
      // Preserve <style> and <defs> from original SVG before removing it
      const originalStyles = Array.from(svgElement.querySelectorAll('style'));
      const originalDefs = svgElement.querySelector('defs');
      
      svgElement.remove();

      const sketchSvg = container.querySelector('svg');
      if (!sketchSvg) throw new Error('svg2roughjs conversion failed');

      const height = sketchSvg.getAttribute('height');
      const width = sketchSvg.getAttribute('width');
      sketchSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);

      // Restore styles and defs to the new SVG
      if (originalStyles.length > 0) {
        originalStyles.forEach(styleEl => {
          const clonedStyle = styleEl.cloneNode(true);
          sketchSvg.insertBefore(clonedStyle, sketchSvg.firstChild);
        });
      }
      if (originalDefs && originalDefs.children.length > 0) {
        let targetDefs = sketchSvg.querySelector('defs');
        if (!targetDefs) {
          targetDefs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
          sketchSvg.insertBefore(targetDefs, sketchSvg.firstChild);
        }
        Array.from(originalDefs.children).forEach(child => {
          targetDefs.appendChild(child.cloneNode(true));
        });
      }


      // Text alignment & font fix for all text elements
      sketchSvg.querySelectorAll('text, tspan').forEach((el) => {
        if (el.getAttribute('data-text-fixed') === 'true') return;
        el.setAttribute('dominant-baseline', 'middle');
        if (opts.fontFamily) el.style.fontFamily = opts.fontFamily;
        el.setAttribute('data-text-fixed', 'true');
      });
      sketchSvg.querySelectorAll('foreignObject').forEach((foreignObj) => {
        if (foreignObj.getAttribute('data-text-fixed') === 'true') return;
        const h = parseFloat(foreignObj.getAttribute('height') || '24');
        const y = parseFloat(foreignObj.getAttribute('y') || '0');
        const newH = h * 1.5;
        foreignObj.setAttribute('height', newH.toString());
        foreignObj.setAttribute('y', (y - (newH - h) / 2).toString());
        foreignObj.setAttribute('overflow', 'visible');
        foreignObj.setAttribute('data-text-fixed', 'true');
        // Only set font-family on text containers; preserve Mermaid's original centering CSS
        foreignObj.querySelectorAll('div, span, p').forEach((el) => {
          if (opts.fontFamily) el.style.fontFamily = opts.fontFamily;
        });
        // Set flex centering only on the outermost div (root HTML element)
        const rootDiv = foreignObj.querySelector('div');
        if (rootDiv) {
          rootDiv.style.display = 'flex';
          rootDiv.style.alignItems = 'center';
          rootDiv.style.justifyContent = 'center';
          rootDiv.style.height = '100%';
          rootDiv.style.lineHeight = '1.2';
          rootDiv.style.overflow = 'visible';
        }
      });

      return sketchSvg.outerHTML;
    }, svgContent, options);

    // Fix unclosed <br> tags (should be <br/> in SVG/XML)
    let fixedResult = result.replace(/<br>/gi, '<br/>');

    // Embed subsetted fonts in SVG (only glyphs used in diagram, both Excalifont & Xiaolai)
    const embeddedFontStyle = await buildSubsettedFontStyle(fixedResult, options.fontFamily);
    if (embeddedFontStyle) {
      fixedResult = fixedResult.replace(
        /(<svg[^>]*>)/,
        `$1\n<style>${embeddedFontStyle}</style>`
      );
    }

    await fs.writeFile(outputFile, fixedResult, 'utf-8');
  } finally {
    await page.close();
    try { await fs.unlink(tempHtmlFile); } catch {}
  }
}

/** Export hand-drawn SVG to PNG or PDF (accepts browser instance). */
async function exportFromSvg(browser, svgFile, outputFile, format, opts) {
  const svgContent = await fs.readFile(svgFile, 'utf-8');
  const fontFaceCSS = buildFontFaceCSS();
  const tempDir = path.join(skillRoot, '.temp');
  const tempHtmlFile = path.join(tempDir, `export-page-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.html`);

  const page = await browser.newPage();
  try {
    await page.setViewport({
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: opts.scale,
    });

    const bgColor = opts.background === 'transparent' ? 'transparent' : opts.background;
    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<style>
  ${fontFaceCSS}
  html, body { margin: 0; padding: 0; background: ${bgColor}; }
  body { display: inline-block; }
  svg { display: block; }
</style>
</head><body>${svgContent}</body></html>`;
    await fs.writeFile(tempHtmlFile, html, 'utf-8');
    await page.goto(pathToFileURL(tempHtmlFile).href, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      const loads = [];
      for (const face of document.fonts) { loads.push(face.load()); }
      await Promise.all(loads);
    });
    await page.waitForSelector('svg', { timeout: 5000 });

    const dimensions = await page.evaluate(() => {
      const svg = document.querySelector('svg');
      if (!svg) return null;

      // Priority 1: viewBox provides the true logical dimensions
      const viewBox = svg.getAttribute('viewBox');
      if (viewBox) {
        const parts = viewBox.split(/[\s,]+/).map(Number);
        if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
          return { width: Math.ceil(parts[2]), height: Math.ceil(parts[3]) };
        }
      }

      // Priority 2: width/height attributes (skip percentage values like "100%")
      const widthAttr = svg.getAttribute('width');
      const heightAttr = svg.getAttribute('height');
      const isPixelValue = (v) => v && !v.includes('%') && !v.includes('em') && !v.includes('rem');
      const w = isPixelValue(widthAttr) ? parseFloat(widthAttr) : 0;
      const h = isPixelValue(heightAttr) ? parseFloat(heightAttr) : 0;
      if (w > 0 && h > 0) {
        return { width: Math.ceil(w), height: Math.ceil(h) };
      }

      // Priority 3: getBoundingClientRect fallback
      const rect = svg.getBoundingClientRect();
      return { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
    });

    if (dimensions) {
      await page.setViewport({
        width: dimensions.width,
        height: dimensions.height,
        deviceScaleFactor: opts.scale,
      });
      await page.goto(pathToFileURL(tempHtmlFile).href, { waitUntil: 'domcontentloaded' });
      await page.evaluate(async () => {
      const loads = [];
      for (const face of document.fonts) { loads.push(face.load()); }
      await Promise.all(loads);
    });
      await page.waitForSelector('svg', { timeout: 5000 });
    }

    if (format === 'png') {
      await page.screenshot({
        path: outputFile,
        fullPage: true,
        omitBackground: bgColor === 'transparent',
      });
    } else if (format === 'pdf') {
      const pdfOpts = { path: outputFile, printBackground: true };
      if (opts.pdfFit && dimensions) {
        pdfOpts.width = `${dimensions.width}px`;
        pdfOpts.height = `${dimensions.height + 20}px`;
      }
      await page.pdf(pdfOpts);
    }
  } finally {
    await page.close();
    try { await fs.unlink(tempHtmlFile); } catch {}
  }
}

/** Render a single mermaid file (or extracted code block). */
async function renderOne(browser, inputFile, outputFile, opts, tempDir) {
  const tempSvgFile = path.join(tempDir, `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.svg`);

  const roughConfig = {
    // 线条间距小 + 线条细：密而不暗，保留 hachure 手绘质感
    hachureGap: 2,
    fillWeight: 1.5,
  };
  if (opts.roughness !== null) roughConfig.roughness = opts.roughness;
  if (opts.bowing !== null) roughConfig.bowing = opts.bowing;
  if (opts.hachureGap !== null) roughConfig.hachureGap = opts.hachureGap;
  if (opts.fillWeight !== null) roughConfig.fillWeight = opts.fillWeight;

  try {
    console.log('📐 Generating standard SVG...');
    await generateStandardSvg(inputFile, tempSvgFile, opts);

    if (opts.noHanddrawn) {
      if (opts.format === 'svg') {
        await fs.copyFile(tempSvgFile, outputFile);
      } else {
        console.log(`📦 Exporting ${opts.format.toUpperCase()}...`);
        await exportFromSvg(browser, tempSvgFile, outputFile, opts.format, opts);
      }
    } else {
      const handdrawnSvg = opts.format === 'svg'
        ? outputFile
        : path.join(tempDir, `handdrawn-${Date.now()}.svg`);

      console.log('🎨 Converting to hand-drawn style...');
      await convertToHandDrawn(browser, tempSvgFile, handdrawnSvg, {
        fontFamily: opts.fontFamily,
        pencilFilter: opts.pencilFilter,
        randomize: opts.randomize,
        seed: opts.seed,
        roughConfig,
      });

      if (opts.format !== 'svg') {
        console.log(`📦 Exporting ${opts.format.toUpperCase()}...`);
        await exportFromSvg(browser, handdrawnSvg, outputFile, opts.format, opts);
        if (handdrawnSvg !== outputFile) {
          try { await fs.unlink(handdrawnSvg); } catch {}
        }
      }
    }

    console.log(`✅ Generated: ${outputFile}`);
  } finally {
    try { await fs.unlink(tempSvgFile); } catch {}
  }
}

async function main() {
  const opts = parseArgs();
  const puppeteer = await loadPuppeteer();

  if (!(await checkMermaidCli())) process.exit(1);

  const tempDir = await ensureTempDir();
  const inputExt = path.extname(opts.input).toLowerCase();

  const browser = await puppeteer.launch({ headless: true });
  try {
    // Markdown input: extract all mermaid code blocks
    if (inputExt === '.md' || inputExt === '.markdown') {
      const mdContent = await fs.readFile(opts.input, 'utf-8');
      const blocks = extractMermaidFromMarkdown(mdContent);

      if (blocks.length === 0) {
        console.error('❌ No mermaid code blocks found in Markdown file');
        process.exit(1);
      }

      console.log(`📄 Extracted ${blocks.length} diagram(s) from Markdown\n`);

      const outputDir = blocks.length > 1 ? opts.output : path.dirname(opts.output);
      if (blocks.length > 1) {
        await fs.mkdir(outputDir, { recursive: true });
      }

      const baseName = path.basename(opts.input, inputExt);

      for (let idx = 0; idx < blocks.length; idx++) {
        const tempMmd = path.join(tempDir, `md-block-${idx}-${Date.now()}.mmd`);
        await fs.writeFile(tempMmd, blocks[idx], 'utf-8');

        const outFile = blocks.length > 1
          ? path.join(outputDir, `${baseName}-${idx + 1}.${opts.format}`)
          : opts.output;

        console.log(`\n--- Diagram ${idx + 1}/${blocks.length} ---`);
        try {
          await renderOne(browser, tempMmd, outFile, opts, tempDir);
        } finally {
          try { await fs.unlink(tempMmd); } catch {}
        }
      }

      if (blocks.length > 1) {
        console.log(`\n✅ Done, ${blocks.length} diagrams exported to ${outputDir}`);
      }
    } else {
      await renderOne(browser, opts.input, opts.output, opts, tempDir);
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error('❌ Error:', e.message);
  process.exit(1);
});
