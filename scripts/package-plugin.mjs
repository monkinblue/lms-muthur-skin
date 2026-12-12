#!/usr/bin/env node
/**
 * Pure-Node LMS Plugin Packager for MuthurSkin (lms-muthur-skin).
 *
 * Stages the built SPA (dist/) alongside plugin/MuthurSkin/ into dist-plugin/MuthurSkin/,
 * builds a deterministic POSIX-path PKZIP archive compatible with LMS Archive::Zip,
 * validates the written archive, computes its SHA-1 digest, and emits dist-plugin/repo.xml.
 *
 * Usage:
 *   node scripts/package-plugin.mjs [--base-url <url>] [--version <semver>]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

const PLUGIN_NAME = 'MuthurSkin';
const PLUGIN_TITLE = 'MU-TH-UR 6000 Skin';
const PLUGIN_DESC = '1979 Alien MU-TH-UR 6000 CRT mainframe terminal web skin for Lyrion Music Server.';
const PLUGIN_CREATOR = 'Squeezelite-JR';
const PLUGIN_HOMEPAGE = 'https://github.com/monkinblue/lms-muthur-skin';
const MIN_LMS_VERSION = '8.0.0';
const MAX_LMS_VERSION = '*';

// Deterministic DOS timestamp: 2025-01-01 00:00:00 (DOS epoch starts at 1980-01-01)
const FIXED_DOS_TIME = 0x0000;
const FIXED_DOS_DATE = ((2025 - 1980) << 9) | (1 << 5) | 1;

const ZIP_LOCAL_HEADER_SIG = 0x04034b50;
const ZIP_CENTRAL_HEADER_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_VERSION_NEEDED = 20;
const ZIP_VERSION_MADE_BY_UNIX = (3 << 8) | 20;
const ZIP_EXT_ATTR_DIR = ((0o040755 << 16) | 0x10) >>> 0;
const ZIP_EXT_ATTR_FILE = (0o100644 << 16) >>> 0;

function parseArgs(argv) {
  const opts = {
    baseUrl: null,
    version: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--base-url') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('Missing value for --base-url');
      }
      opts.baseUrl = value;
      i += 1;
    } else if (arg.startsWith('--base-url=')) {
      opts.baseUrl = arg.slice('--base-url='.length);
    } else if (arg === '--version') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('Missing value for --version');
      }
      opts.version = value;
      i += 1;
    } else if (arg.startsWith('--version=')) {
      opts.version = arg.slice('--version='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

function printUsage() {
  console.log(`Usage: node scripts/package-plugin.mjs [options]

Options:
  --base-url <url>   Base download URL for repo.xml (default: GitHub Releases URL template)
  --version <ver>    Override plugin version (default: package.json version)
  -h, --help         Show this help message
`);
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

// IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function copyDirRecursive(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function collectArchiveEntries(rootDir, archivePrefix) {
  const items = [];

  function walk(currentDir, currentRelPosix) {
    const dirZipPath = currentRelPosix ? `${archivePrefix}/${currentRelPosix}/` : `${archivePrefix}/`;
    items.push({
      archivePath: dirZipPath,
      isDir: true,
      fullPath: currentDir,
    });

    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = currentRelPosix ? `${currentRelPosix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(fullPath, relPosix);
      } else if (entry.isFile()) {
        items.push({
          archivePath: `${archivePrefix}/${relPosix}`,
          isDir: false,
          fullPath,
        });
      }
    }
  }

  walk(rootDir, '');
  items.sort((a, b) => (a.archivePath < b.archivePath ? -1 : a.archivePath > b.archivePath ? 1 : 0));
  return items;
}

function createDeterministicZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.archivePath, 'utf8');
    const isAscii = [...entry.archivePath].every((ch) => ch.charCodeAt(0) < 0x80);
    const flags = isAscii ? 0x0000 : 0x0800;

    let rawData = Buffer.alloc(0);
    let compData = Buffer.alloc(0);
    let method = 0;
    let crc = 0;

    if (!entry.isDir) {
      rawData = fs.readFileSync(entry.fullPath);
      crc = crc32(rawData);
      if (rawData.length > 0) {
        const deflated = zlib.deflateRawSync(rawData, { level: 9 });
        if (deflated.length < rawData.length) {
          method = 8;
          compData = deflated;
        } else {
          method = 0;
          compData = rawData;
        }
      }
    }

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(ZIP_LOCAL_HEADER_SIG, 0);
    localHeader.writeUInt16LE(ZIP_VERSION_NEEDED, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(FIXED_DOS_TIME, 10);
    localHeader.writeUInt16LE(FIXED_DOS_DATE, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compData.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(ZIP_CENTRAL_HEADER_SIG, 0);
    centralHeader.writeUInt16LE(ZIP_VERSION_MADE_BY_UNIX, 4);
    centralHeader.writeUInt16LE(ZIP_VERSION_NEEDED, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(FIXED_DOS_TIME, 12);
    centralHeader.writeUInt16LE(FIXED_DOS_DATE, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compData.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(entry.isDir ? ZIP_EXT_ATTR_DIR : ZIP_EXT_ATTR_FILE, 38);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, nameBytes, compData);
    centralParts.push(centralHeader, nameBytes);

    offset += localHeader.length + nameBytes.length + compData.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(ZIP_EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuffer, eocd]);
}

function validateZipArchive(zipBuffer, requiredEntries) {
  if (!zipBuffer || zipBuffer.length < 22) {
    throw new Error('Generated ZIP archive is empty or truncated.');
  }

  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i -= 1) {
    if (zipBuffer.readUInt32LE(i) === ZIP_EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('ZIP validation failed: End of Central Directory record not found.');
  }

  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  if (cdOffset + cdSize > eocdOffset) {
    throw new Error('ZIP validation failed: Central Directory exceeds archive bounds.');
  }

  const foundPaths = new Set();
  let cursor = cdOffset;

  for (let i = 0; i < entryCount; i += 1) {
    if (zipBuffer.readUInt32LE(cursor) !== ZIP_CENTRAL_HEADER_SIG) {
      throw new Error(`ZIP validation failed: invalid Central Directory signature at entry ${i}.`);
    }

    const method = zipBuffer.readUInt16LE(cursor + 10);
    const expectedCrc = zipBuffer.readUInt32LE(cursor + 16);
    const compSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localOffset = zipBuffer.readUInt32LE(cursor + 42);

    const entryPath = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    if (entryPath.includes('\\')) {
      throw new Error(`ZIP validation failed: Windows backslash path found: ${entryPath}`);
    }
    foundPaths.add(entryPath);

    if (zipBuffer.readUInt32LE(localOffset) !== ZIP_LOCAL_HEADER_SIG) {
      throw new Error(`ZIP validation failed: invalid Local File Header for ${entryPath}`);
    }
    const localNameLen = zipBuffer.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compSlice = zipBuffer.subarray(dataStart, dataStart + compSize);

    let unpacked;
    if (method === 0) {
      unpacked = compSlice;
    } else if (method === 8) {
      unpacked = zlib.inflateRawSync(compSlice);
    } else {
      throw new Error(`ZIP validation failed: unsupported compression method ${method} for ${entryPath}`);
    }

    if (unpacked.length !== uncompSize) {
      throw new Error(`ZIP validation failed: size mismatch for ${entryPath} (${unpacked.length} !== ${uncompSize})`);
    }

    const actualCrc = entryPath.endsWith('/') ? 0 : crc32(unpacked);
    if (actualCrc !== expectedCrc) {
      throw new Error(`ZIP validation failed: CRC-32 mismatch for ${entryPath}`);
    }

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  for (const required of requiredEntries) {
    if (!foundPaths.has(required)) {
      throw new Error(`ZIP validation failed: missing required entry "${required}"`);
    }
  }

  return {
    entryCount,
    fileCount: [...foundPaths].filter((p) => !p.endsWith('/')).length,
    foundPaths,
  };
}

function buildInstallXml(templateXml, version) {
  if (!/<version>[^<]*<\/version>/.test(templateXml)) {
    throw new Error('plugin/MuthurSkin/install.xml is missing a <version>...</version> element.');
  }
  return templateXml
    .replace(/\r\n/g, '\n')
    .replace(/<version>[^<]*<\/version>/, `<version>${escapeXml(version)}</version>`);
}

function buildRepoXml({ version, zipUrl, sha1Hex }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<extensions>
  <details>
    <title lang="EN">${escapeXml(PLUGIN_TITLE)} Repository</title>
  </details>
  <plugins>
    <plugin name="${escapeXml(PLUGIN_NAME)}" version="${escapeXml(version)}" minTarget="${escapeXml(MIN_LMS_VERSION)}" maxTarget="${escapeXml(MAX_LMS_VERSION)}">
      <title lang="EN">${escapeXml(PLUGIN_TITLE)}</title>
      <desc lang="EN">${escapeXml(PLUGIN_DESC)}</desc>
      <url>${escapeXml(zipUrl)}</url>
      <sha>${escapeXml(sha1Hex)}</sha>
      <creator>${escapeXml(PLUGIN_CREATOR)}</creator>
      <link>${escapeXml(PLUGIN_HOMEPAGE)}</link>
      <category>skin</category>
    </plugin>
  </plugins>
</extensions>
`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const pkgPath = path.join(projectRoot, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    throw new Error(`Missing package.json at ${pkgPath}`);
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8').replace(/^\uFEFF/, ''));
  const version = (opts.version || pkg.version || '').trim();
  if (!version) {
    throw new Error('Could not determine plugin version from package.json or --version.');
  }

  const distDir = path.join(projectRoot, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(distDir) || !fs.existsSync(distIndexPath)) {
    throw new Error(
      `Built SPA not found at ${distIndexPath}. Run "npm run build" in lms-muthur-skin before packaging.`,
    );
  }

  const distIndexHtml = fs.readFileSync(distIndexPath, 'utf8');
  if (distIndexHtml.includes('[%') || distIndexHtml.includes('%]')) {
    throw new Error(
      'dist/index.html contains Template Toolkit delimiters ("[%" or "%]"), which LMS parses on HTML skin templates.',
    );
  }

  const pluginSourceDir = path.join(projectRoot, 'plugin', PLUGIN_NAME);
  const requiredPluginSources = [
    'install.xml',
    'Plugin.pm',
    'strings.txt',
    'custom-types.conf',
    path.join('HTML', 'muthur', 'skinconfig.yml'),
  ];
  for (const rel of requiredPluginSources) {
    const abs = path.join(pluginSourceDir, rel);
    if (!fs.existsSync(abs)) {
      throw new Error(`Missing required plugin source file: ${abs}`);
    }
  }

  const outDir = path.join(projectRoot, 'dist-plugin');
  const stagedPluginDir = path.join(outDir, PLUGIN_NAME);
  const stagedHtmlDir = path.join(stagedPluginDir, 'HTML', 'muthur');

  fs.mkdirSync(outDir, { recursive: true });
  fs.rmSync(stagedPluginDir, { recursive: true, force: true });
  fs.mkdirSync(stagedHtmlDir, { recursive: true });

  // Stage plugin metadata & Perl module with normalized LF line endings on text manifests.
  const installXmlTemplate = fs.readFileSync(path.join(pluginSourceDir, 'install.xml'), 'utf8');
  fs.writeFileSync(path.join(stagedPluginDir, 'install.xml'), buildInstallXml(installXmlTemplate, version), 'utf8');

  for (const textFile of ['Plugin.pm', 'strings.txt', 'custom-types.conf']) {
    const content = fs.readFileSync(path.join(pluginSourceDir, textFile), 'utf8').replace(/\r\n/g, '\n');
    fs.writeFileSync(path.join(stagedPluginDir, textFile), content, 'utf8');
  }

  // Stage built SPA into HTML/muthur/** and ensure skinconfig.yml is present.
  copyDirRecursive(distDir, stagedHtmlDir);
  const skinConfigContent = fs
    .readFileSync(path.join(pluginSourceDir, 'HTML', 'muthur', 'skinconfig.yml'), 'utf8')
    .replace(/\r\n/g, '\n');
  fs.writeFileSync(path.join(stagedHtmlDir, 'skinconfig.yml'), skinConfigContent, 'utf8');

  // Create deterministic ZIP archive with POSIX '/' paths rooted at MuthurSkin/
  const zipFileName = `${PLUGIN_NAME}-${version}.zip`;
  const zipPath = path.join(outDir, zipFileName);
  const archiveEntries = collectArchiveEntries(stagedPluginDir, PLUGIN_NAME);
  const zipBuffer = createDeterministicZip(archiveEntries);
  fs.writeFileSync(zipPath, zipBuffer);

  // Read back and mathematically verify ZIP structure + CRCs + required LMS plugin files
  const writtenZipBytes = fs.readFileSync(zipPath);
  const validation = validateZipArchive(writtenZipBytes, [
    `${PLUGIN_NAME}/install.xml`,
    `${PLUGIN_NAME}/Plugin.pm`,
    `${PLUGIN_NAME}/strings.txt`,
    `${PLUGIN_NAME}/custom-types.conf`,
    `${PLUGIN_NAME}/HTML/muthur/index.html`,
    `${PLUGIN_NAME}/HTML/muthur/skinconfig.yml`,
  ]);

  const sha1Hex = crypto.createHash('sha1').update(writtenZipBytes).digest('hex');

  const defaultBaseUrl = `${PLUGIN_HOMEPAGE}/releases/download/v${version}`;
  const baseUrl = (opts.baseUrl || defaultBaseUrl).replace(/\/+$/, '');
  const zipUrl = `${baseUrl}/${zipFileName}`;

  const repoXmlPath = path.join(outDir, 'repo.xml');
  const repoXml = buildRepoXml({ version, zipUrl, sha1Hex });
  fs.writeFileSync(repoXmlPath, repoXml, 'utf8');

  console.log('============================================================');
  console.log(`  ${PLUGIN_TITLE} — LMS Plugin Package Ready`);
  console.log('============================================================');
  console.log(`  Plugin Name : ${PLUGIN_NAME}`);
  console.log(`  Version     : ${version}`);
  console.log(`  Staged Dir  : ${stagedPluginDir}`);
  console.log(`  ZIP Archive : ${zipPath}`);
  console.log(`  ZIP Size    : ${writtenZipBytes.length.toLocaleString('en-US')} bytes`);
  console.log(`  Entries     : ${validation.fileCount} files (${validation.entryCount} total entries)`);
  console.log(`  SHA-1       : ${sha1Hex}`);
  console.log(`  Repo XML    : ${repoXmlPath}`);
  console.log(`  Release URL : ${zipUrl}`);
  console.log('============================================================');
}

try {
  main();
} catch (err) {
  console.error(`[package-plugin] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
