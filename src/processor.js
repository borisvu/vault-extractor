import fs from 'fs/promises';
import { createReadStream, createWriteStream } from 'fs';
import path from 'path';
import { load as loadYaml } from 'js-yaml';
import cliProgress from 'cli-progress';
import { loadConfig } from './config.js';

const OUTPUT_NAME_SEPARATOR = ' - ';
const FRONTMATTER_OPEN = /^---[ \t]*\r?\n/;
const FRONTMATTER_CLOSE = /\r?\n---[ \t]*\r?\n/;
const FRONTMATTER_CLOSE_AT_EOF = /\r?\n---[ \t]*(?:\r?\n|$)/;

/**
 * Output file name (without extension) for a configured folder: every path segment,
 * joined with " - ", so "PARA/2 Areas" -> "PARA - 2 Areas" and "A/Notes" != "B/Notes".
 * The vault root ("" or ".") is named after the vault directory.
 */
export function outputNameFor(folder, vaultPath) {
  const segments = String(folder)
    .split(/[\\/]+/)
    .filter((s) => s && s !== '.');
  return segments.length ? segments.join(OUTPUT_NAME_SEPARATOR) : path.basename(vaultPath);
}

/**
 * Split leading YAML frontmatter from note text. Accepts LF and CRLF line endings.
 * Returns null when more input is needed to decide (streaming), otherwise
 * { frontmatter: string|null, head: verbatim frontmatter block incl. delimiters, body }.
 */
export function splitFrontmatter(text, final) {
  const open = FRONTMATTER_OPEN.exec(text);
  if (!open) {
    const couldStillOpen = !final && /^-{0,3}[ \t]*\r?$/.test(text);
    return couldStillOpen ? null : { frontmatter: null, head: '', body: text };
  }
  // Search from the opener's own newline so an empty block ("---\n---\n") is found.
  const from = open[0].length - 1;
  const close = (final ? FRONTMATTER_CLOSE_AT_EOF : FRONTMATTER_CLOSE).exec(text.slice(from));
  if (!close) return final ? { frontmatter: null, head: '', body: text } : null;
  const closeStart = from + close.index;
  const closeEnd = closeStart + close[0].length;
  return {
    frontmatter: closeStart > open[0].length ? text.slice(open[0].length, closeStart) : '',
    head: text.slice(0, closeEnd),
    body: text.slice(closeEnd),
  };
}

function validateFrontmatter(text) {
  const data = loadYaml(text);
  if (data === undefined || data === null) return; // empty block
  if (typeof data !== 'object') {
    throw new Error('Frontmatter must be a valid YAML object');
  }
  if (data.date && isNaN(Date.parse(data.date))) {
    throw new Error('Invalid date format in frontmatter');
  }
}

async function findMarkdownFiles(dir) {
  const files = [];
  const items = await fs.readdir(dir, { withFileTypes: true });

  for (const item of items.sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) {
      files.push(...(await findMarkdownFiles(fullPath)));
    } else if (item.isFile() && item.name.endsWith('.md')) {
      files.push(fullPath);
    }
  }

  return files;
}

async function processFile(filePath, writeStream, relativePath, logger) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    let passthrough = false;

    // Heading, then the frontmatter block and body exactly as they are in the note.
    const emit = (parts) => {
      writeStream.write(`\n# ${relativePath}\n\n`);
      if (parts.frontmatter !== null) {
        try {
          validateFrontmatter(parts.frontmatter);
        } catch (error) {
          logger.warn(`Invalid frontmatter in ${filePath}: ${error.message}`);
        }
      }
      if (parts.head) writeStream.write(parts.head);
      if (parts.body) writeStream.write(parts.body);
      passthrough = true;
      buffer = '';
    };

    const readStream = createReadStream(filePath, { encoding: 'utf8' });

    readStream.on('data', (chunk) => {
      if (passthrough) {
        writeStream.write(chunk);
        return;
      }
      buffer += chunk;
      const parts = splitFrontmatter(buffer, false);
      if (parts) emit(parts);
    });

    readStream.on('end', () => {
      if (!passthrough) emit(splitFrontmatter(buffer, true));
      writeStream.write('\n\n');
      resolve();
    });

    readStream.on('error', (error) => {
      reject(error);
    });
  });
}

export async function processVault(configPath, logger) {
  const config = await loadConfig(configPath);
  const allFiles = new Map(); // Track all files to avoid duplicates
  const processedFiles = new Set(); // Track successfully processed files

  // Distinct output names per folder; refuse to silently merge two folders into one file.
  const outputNames = new Map();
  const claimedBy = new Map();
  for (const folder of config.folders) {
    const name = outputNameFor(folder, config.vault);
    const key = name.toLowerCase(); // case-insensitive file systems (macOS, Windows)
    const resolved = path.resolve(config.vault, folder);
    const owner = claimedBy.get(key);
    if (owner && owner.resolved !== resolved) {
      throw new Error(
        `Folders "${owner.folder}" and "${folder}" would both be written to "${name}.md"`
      );
    }
    claimedBy.set(key, { folder, resolved });
    outputNames.set(folder, name);
  }

  // Create progress bar
  const progressBar = new cliProgress.SingleBar({
    format: 'Processing |{bar}| {percentage}% || {value}/{total} files',
    barCompleteChar: '█',
    barIncompleteChar: '░',
  });

  try {
    // First pass: collect all files
    for (const folder of config.folders) {
      const sourceDir = path.join(config.vault, folder);
      try {
        const files = await findMarkdownFiles(sourceDir);
        files.forEach((file) => allFiles.set(file, folder));
      } catch (error) {
        logger.warn(`Skipping folder ${folder}: ${error.message}`);
      }
    }

    // If no files found, this might indicate a problem with the vault
    if (allFiles.size === 0) {
      throw new Error(`No markdown files found in vault: ${config.vault}`);
    }

    const totalFiles = allFiles.size;
    progressBar.start(totalFiles, 0);

    // Create a Map to track write streams
    const writeStreams = new Map();

    // Second pass: process files
    for (const [file, folder] of allFiles) {
      const sourceDir = path.join(config.vault, folder);
      const outputPath = path.join(config.output, `${outputNames.get(folder)}.md`);

      try {
        // Get or create write stream
        let writeStream = writeStreams.get(outputPath);
        if (!writeStream) {
          writeStream = createWriteStream(outputPath, { flags: 'w' }); // 'w' to overwrite
          writeStreams.set(outputPath, writeStream);
        }

        const relativePath = path.relative(sourceDir, file);
        await processFile(file, writeStream, relativePath, logger);
        processedFiles.add(file);
        progressBar.update(processedFiles.size);
      } catch (error) {
        logger.error(`Error processing ${file}: ${error.message}`);
      }
    }

    // Close all write streams and wait until every output file is flushed
    await Promise.all(
      [...writeStreams.values()].map(
        (writeStream) =>
          new Promise((resolve, reject) => {
            writeStream.on('error', reject);
            writeStream.end(resolve);
          })
      )
    );

    // Log final statistics
    logger.info('Processing complete');
    logger.info(`Total folders processed: ${config.folders.length}`);
    logger.info(`Total files processed: ${processedFiles.size}/${totalFiles}`);
  } finally {
    progressBar.stop();
  }

  return {
    totalFiles: allFiles.size,
    processedFiles: processedFiles.size,
  };
}
