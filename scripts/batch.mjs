#!/usr/bin/env node
/**
 * Mermaid Hand-Drawn Batch Renderer
 * Batch render Mermaid diagrams to hand-drawn style SVG/PNG/PDF
 * Uses async concurrency for better performance.
 */
import { spawn } from 'child_process';
import fs from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONCURRENCY = 3;

const HELP = `Usage: node batch.mjs --input-dir <dir> --output-dir <dir> [options]

Options:
  -i, --input-dir <dir>    Input directory containing .mmd files [required]
  -o, --output-dir <dir>   Output directory [required]
  -e, --format <fmt>       Output format: svg, png, pdf (default: svg)
  -t, --theme <name>       Mermaid theme (default: default)
      --bg <color>         Background color (default: transparent)
  -s, --scale <number>     Scale factor, affects PNG resolution (default: 1)
      --font <name>        Font family (default: 'Excalifont, Xiaolai, cursive')
      --pencil-filter      Enable pencil filter effect
      --no-randomize       Disable randomization (consistent output)
      --seed <number>      Random seed
      --roughness <number> Roughness
      --bowing <number>    Bowing
      --no-handdrawn       Skip hand-drawn conversion
      --concurrency <n>    Max parallel renders (default: ${DEFAULT_CONCURRENCY})`;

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
    inputDir: null,
    outputDir: null,
    format: 'svg',
    theme: 'default',
    background: 'transparent',
    scale: 1,
    fontFamily: 'Excalifont, Xiaolai, cursive',
    pencilFilter: false,
    randomize: true,
    seed: null,
    roughness: null,
    bowing: null,
    noHanddrawn: false,
    concurrency: DEFAULT_CONCURRENCY,
  };

  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    const val = args[i + 1];
    switch (key) {
      case '--input-dir': case '-i': opts.inputDir = val; i++; break;
      case '--output-dir': case '-o': opts.outputDir = val; i++; break;
      case '--format': case '-e': opts.format = val; i++; break;
      case '--theme': case '-t': opts.theme = val; i++; break;
      case '--background': case '--bg': opts.background = val; i++; break;
      case '--scale': case '-s': opts.scale = parseNumericArg(val, 'scale', parseFloat); i++; break;
      case '--font-family': case '--font': opts.fontFamily = val === 'null' ? null : val; i++; break;
      case '--pencil-filter': opts.pencilFilter = true; break;
      case '--no-randomize': opts.randomize = false; break;
      case '--no-handdrawn': opts.noHanddrawn = true; break;
      case '--seed': opts.seed = parseNumericArg(val, 'seed'); i++; break;
      case '--roughness': opts.roughness = parseNumericArg(val, 'roughness', parseFloat); i++; break;
      case '--bowing': opts.bowing = parseNumericArg(val, 'bowing', parseFloat); i++; break;
      case '--concurrency': opts.concurrency = parseNumericArg(val, 'concurrency'); i++; break;
      case '--help': case '-h': console.log(HELP); process.exit(0);
    }
  }

  if (!opts.inputDir || !opts.outputDir) {
    console.error('Error: --input-dir and --output-dir are required.');
    process.exit(1);
  }
  if (!existsSync(opts.inputDir)) {
    console.error(`Error: Input directory not found: ${opts.inputDir}`);
    process.exit(1);
  }
  return opts;
}

/** Spawn render.mjs with array args (safe from shell injection). */
function spawnRender(renderScript, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [renderScript, ...args], {
      stdio: 'inherit',
      timeout: 120000,
    });
    child.on('close', (code) => {
      if (code === 0) return resolve();
      reject(new Error(`Render exited with code ${code}`));
    });
    child.on('error', reject);
  });
}

/** Run tasks with concurrency limit. */
async function runWithConcurrency(tasks, limit) {
  const results = [];
  let index = 0;

  async function worker() {
    while (index < tasks.length) {
      const currentIndex = index++;
      results[currentIndex] = await tasks[currentIndex]();
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, tasks.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}

async function main() {
  const opts = parseArgs();
  await fs.mkdir(opts.outputDir, { recursive: true });

  const files = await fs.readdir(opts.inputDir);
  const mmdFiles = files.filter((f) => f.endsWith('.mmd'));

  if (mmdFiles.length === 0) {
    console.error('No .mmd files found');
    process.exit(1);
  }

  console.log(`Found ${mmdFiles.length} diagram file(s), concurrency: ${opts.concurrency}\n`);

  const renderScript = path.join(__dirname, 'render.mjs');
  let success = 0;
  let failed = 0;

  const tasks = mmdFiles.map((file) => async () => {
    const input = path.join(opts.inputDir, file);
    const output = path.join(opts.outputDir, file.replace('.mmd', `-handdrawn.${opts.format}`));

    const args = [
      '--input', input,
      '--output', output,
      '--theme', opts.theme,
      '--bg', opts.background,
      '--scale', String(opts.scale),
      '--format', opts.format,
    ];
    if (opts.fontFamily) args.push('--font', opts.fontFamily);
    if (opts.pencilFilter) args.push('--pencil-filter');
    if (!opts.randomize) args.push('--no-randomize');
    if (opts.noHanddrawn) args.push('--no-handdrawn');
    if (opts.seed !== null) args.push('--seed', String(opts.seed));
    if (opts.roughness !== null) args.push('--roughness', String(opts.roughness));
    if (opts.bowing !== null) args.push('--bowing', String(opts.bowing));

    try {
      await spawnRender(renderScript, args);
      console.log(`✓ ${file}`);
      success++;
    } catch {
      console.error(`✗ ${file}`);
      failed++;
    }
  });

  await runWithConcurrency(tasks, opts.concurrency);

  console.log(`\n${success}/${mmdFiles.length} diagram(s) rendered successfully`);
  if (failed > 0) console.error(`${failed} failed`);
}

main().catch((e) => {
  console.error('❌ Error:', e.message);
  process.exit(1);
});
