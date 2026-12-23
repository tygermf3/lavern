/**
 * Local-only AES-256-GCM PII Vault & In-Memory .docx Placeholder Hydrator.
 *
 * ZERO network calls, ZERO LLM calls, ZERO plaintext PII written to disk (%TEMP% never used).
 * Handles Word XML `<w:r><w:t>` run-splitting across `[TOKEN]` / `` `[TOKEN]` `` boundaries
 * and verifies zero unreplaced `[TOKEN]` placeholders remain in hydrated `.docx` files.
 *
 * Usage (PowerShell):
 *   $env:LAVERN_PII_KEY = "your-passphrase"
 *   npx tsx scripts/pii-hydrate.ts init "<MatterRoot>"
 *   npx tsx scripts/pii-hydrate.ts list "<MatterRoot>"
 *   npx tsx scripts/pii-hydrate.ts set "<MatterRoot>" CLIENT_NAME "Jane Doe" [--type text|date|address_block|image] [--format "MMMM D, YYYY"]
 *   npx tsx scripts/pii-hydrate.ts import "<MatterRoot>" "<tokens.json>"
 *   npx tsx scripts/pii-hydrate.ts hydrate "<MatterRoot>" "<input.docx>" "<output.docx>"
 *   npx tsx scripts/pii-hydrate.ts verify "<output.docx>"
 */

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import JSZip from 'jszip';

type DateFormat = 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'MMMM D, YYYY';

export type TokenField =
  | { type: 'text'; value: string }
  | { type: 'date'; value: string; format?: DateFormat }
  | { type: 'address_block'; value: string }
  | { type: 'image'; path: string };

export type TokenFile = Record<string, TokenField>;

const ALGO = 'aes-256-gcm';

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return crypto.scryptSync(passphrase, salt, 32);
}

export function encryptTokenVault(data: TokenFile, passphrase: string): Buffer {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(passphrase, salt);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data, null, 2), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('LVN1'), salt, iv, tag, ciphertext]);
}

export function decryptTokenVault(buf: Buffer, passphrase: string): TokenFile {
  if (buf.subarray(0, 4).toString('ascii') !== 'LVN1') {
    throw new Error('Invalid tokens.enc header (expected LVN1).');
  }
  const salt = buf.subarray(4, 20);
  const iv = buf.subarray(20, 32);
  const tag = buf.subarray(32, 48);
  const ciphertext = buf.subarray(48);
  const key = deriveKey(passphrase, salt);
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(plaintext) as TokenFile;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatDate(iso: string, fmt?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  if (fmt === 'MM/DD/YYYY') return `${mm}/${dd}/${yyyy}`;
  if (fmt === 'MMMM D, YYYY') {
    return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }
  return `${yyyy}-${mm}-${dd}`;
}

function renderTokenXml(field: TokenField): string {
  if (field.type === 'text') return escapeXml(field.value);
  if (field.type === 'date') return escapeXml(formatDate(field.value, field.format));
  if (field.type === 'address_block') {
    return field.value.split(/\r?\n/).map(escapeXml).join('</w:t><w:br/><w:t xml:space="preserve">');
  }
  return `[IMAGE: ${escapeXml(path.basename(field.path))}]`;
}

/**
 * Word frequently splits bracketed tokens like `[CLIENT_NAME]` across multiple
 * `<w:r>...<w:t>...</w:t></w:r>` runs or inserts `<w:proofErr .../>` tags in the middle.
 *
 * Within each `<w:p>...</w:p>` paragraph, this normalizer strips transient
 * `w:proofErr` / `w:bookmark` markers and coalesces adjacent `<w:t>` runs when an unclosed
 * `[` (or `` `[ ``) spans across run boundaries so `[TOKEN]` is contiguous inside one `<w:t>`.
 */
export function normalizeSplitBracketRunsInXml(xml: string): string {
  return xml.replace(/<w:p\b[\s\S]*?<\/w:p>/g, (paragraph) => {
    const cleaned = paragraph
      .replace(/<w:proofErr\b[^>]*\/>/g, '')
      .replace(/<w:bookmarkStart\b[^>]*\/>/g, '')
      .replace(/<w:bookmarkEnd\b[^>]*\/>/g, '');

    // Iteratively merge `<w:t...>LEFT</w:t></w:r>(optional rPr-identical or bare run)<w:r...><w:t...>RIGHT</w:t>`
    // whenever LEFT has an unclosed `[` before `]` and RIGHT helps close it.
    let current = cleaned;
    const splitRunPattern = /(<w:t(?:\s+[^>]*)?>)([^<]*\[[^\]<]*)<\/w:t><\/w:r>\s*<w:r(?:\s+[^>]*)?>(?:<w:rPr>[\s\S]*?<\/w:rPr>)?<w:t(?:\s+[^>]*)?>([^<]*)<\/w:t>/g;
    for (let pass = 0; pass < 12; pass++) {
      const next = current.replace(splitRunPattern, (_m, openTag: string, left: string, right: string) => {
        const preserveTag = openTag.includes('xml:space') ? openTag : '<w:t xml:space="preserve">';
        return `${preserveTag}${left}${right}</w:t>`;
      });
      if (next === current) break;
      current = next;
    }
    return current;
  });
}

/** Extract plain text across all `<w:t>` nodes in a Word XML document to detect unreplaced `[UPPERCASE_TOKEN]` placeholders. */
export function findUnreplacedTokensInXml(xml: string): string[] {
  const plain = Array.from(xml.matchAll(/<w:t(?:\s+[^>]*)?>([^<]*)<\/w:t>/g))
    .map(m => m[1])
    .join('');
  const matches = plain.match(/\[[A-Z][A-Z0-9_]{2,}\]/g) ?? [];
  return Array.from(new Set(matches)).filter(t => !t.startsWith('[IMAGE:'));
}

export async function hydrateDocxBufferInMemory(
  docxBuffer: Buffer,
  tokens: TokenFile,
): Promise<{ outputBuffer: Buffer; replacedCount: number; unreplacedTokens: string[] }> {
  const zip = await JSZip.loadAsync(docxBuffer);
  let replacedCount = 0;
  const unreplacedSet = new Set<string>();

  const xmlNames = Object.keys(zip.files).filter(name => /^word\/.*\.xml$/i.test(name));
  for (const name of xmlNames) {
    const entry = zip.file(name);
    if (!entry) continue;
    const rawXml = await entry.async('string');
    let xml = normalizeSplitBracketRunsInXml(rawXml);

    for (const [key, field] of Object.entries(tokens)) {
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`\`?\\[${escaped}\\]\`?`, 'g');
      const replacement = renderTokenXml(field);
      xml = xml.replace(pattern, () => {
        replacedCount++;
        return replacement;
      });
    }

    for (const leftover of findUnreplacedTokensInXml(xml)) {
      unreplacedSet.add(leftover);
    }

    zip.file(name, xml);
  }

  const outputBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    outputBuffer,
    replacedCount,
    unreplacedTokens: Array.from(unreplacedSet),
  };
}

export async function verifyDocxBuffer(docxBuffer: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(docxBuffer);
  const unreplacedSet = new Set<string>();
  const xmlNames = Object.keys(zip.files).filter(name => /^word\/.*\.xml$/i.test(name));
  for (const name of xmlNames) {
    const entry = zip.file(name);
    if (!entry) continue;
    const rawXml = await entry.async('string');
    const normalized = normalizeSplitBracketRunsInXml(rawXml);
    for (const leftover of findUnreplacedTokensInXml(normalized)) {
      unreplacedSet.add(leftover);
    }
  }
  return Array.from(unreplacedSet);
}

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (cmd === 'verify') {
    const targetDocx = args[1];
    if (!targetDocx) {
      console.error('Usage: npx tsx scripts/pii-hydrate.ts verify "<output.docx>"');
      process.exit(1);
    }
    const leftovers = await verifyDocxBuffer(fs.readFileSync(path.resolve(targetDocx)));
    if (leftovers.length > 0) {
      console.error(`Unreplaced tokens found (${leftovers.length}): ${leftovers.join(', ')}`);
      process.exit(2);
    }
    console.log(`Verified clean: 0 unreplaced [TOKEN] placeholders in ${path.resolve(targetDocx)}`);
    return;
  }

  const matterRoot = args[1];
  const passphrase = process.env.LAVERN_PII_KEY;
  if (!cmd || !matterRoot || !passphrase) {
    console.error('Usage:');
    console.error('  $env:LAVERN_PII_KEY="..."');
    console.error('  npx tsx scripts/pii-hydrate.ts init "<MatterRoot>"');
    console.error('  npx tsx scripts/pii-hydrate.ts list "<MatterRoot>"');
    console.error('  npx tsx scripts/pii-hydrate.ts set "<MatterRoot>" <KEY> "<VALUE>" [--type text|date|address_block|image] [--format "MMMM D, YYYY"]');
    console.error('  npx tsx scripts/pii-hydrate.ts import "<MatterRoot>" "<tokens.json>"');
    console.error('  npx tsx scripts/pii-hydrate.ts hydrate "<MatterRoot>" "<input.docx>" "<output.docx>"');
    console.error('  npx tsx scripts/pii-hydrate.ts verify "<output.docx>"');
    process.exit(1);
  }

  const piiDir = path.join(path.resolve(matterRoot), 'PII');
  const encPath = path.join(piiDir, 'tokens.enc');

  if (cmd === 'init') {
    fs.mkdirSync(piiDir, { recursive: true });
    if (fs.existsSync(encPath)) {
      console.error(`Already exists: ${encPath}`);
      process.exit(1);
    }
    const template: TokenFile = {
      CLIENT_NAME: { type: 'text', value: 'Jane Doe' },
      COUNTERPARTY_NAME: { type: 'text', value: 'Acme Property LLC' },
      NOTICE_DATE: { type: 'date', value: new Date().toISOString().slice(0, 10), format: 'MMMM D, YYYY' },
      COUNTERPARTY_ADDRESS: {
        type: 'address_block',
        value: 'Acme Property LLC\nAttn: Legal Department\n123 Main St\nSuite 400\nPhoenix, AZ 85001-1234',
      },
      SIGNATURE_IMG: { type: 'image', path: 'C:\\path\\to\\signature.png' },
    };
    fs.writeFileSync(encPath, encryptTokenVault(template, passphrase));
    console.log(`Created encrypted vault: ${encPath}`);
    return;
  }

  if (cmd === 'list') {
    const tokens = decryptTokenVault(fs.readFileSync(encPath), passphrase);
    for (const [k, v] of Object.entries(tokens)) {
      console.log(`${k} (${v.type})`);
    }
    return;
  }

  if (cmd === 'set') {
    const key = (args[2] ?? '').trim().replace(/^\[|\]$/g, '');
    const val = args[3];
    if (!key || val === undefined) {
      console.error('Usage: npx tsx scripts/pii-hydrate.ts set "<MatterRoot>" <KEY> "<VALUE>" [--type text|date|address_block|image] [--format "MMMM D, YYYY"]');
      process.exit(1);
    }
    fs.mkdirSync(piiDir, { recursive: true });
    const existing: TokenFile = fs.existsSync(encPath)
      ? decryptTokenVault(fs.readFileSync(encPath), passphrase)
      : {};
    const fieldType = (parseFlag(args, '--type') ?? 'text') as TokenField['type'];
    const fmt = parseFlag(args, '--format') as DateFormat | undefined;
    if (fieldType === 'image') {
      existing[key] = { type: 'image', path: val };
    } else if (fieldType === 'date') {
      existing[key] = { type: 'date', value: val, ...(fmt ? { format: fmt } : {}) };
    } else if (fieldType === 'address_block') {
      existing[key] = { type: 'address_block', value: val.replace(/\\n/g, '\n') };
    } else {
      existing[key] = { type: 'text', value: val };
    }
    fs.writeFileSync(encPath, encryptTokenVault(existing, passphrase));
    console.log(`Saved token [${key}] (${fieldType}) in ${encPath}`);
    return;
  }

  if (cmd === 'import') {
    const jsonPath = args[2];
    if (!jsonPath) {
      console.error('Usage: npx tsx scripts/pii-hydrate.ts import "<MatterRoot>" "<tokens.json>"');
      process.exit(1);
    }
    fs.mkdirSync(piiDir, { recursive: true });
    const raw = JSON.parse(fs.readFileSync(path.resolve(jsonPath), 'utf8')) as Record<string, TokenField | string>;
    const normalized: TokenFile = {};
    for (const [k, v] of Object.entries(raw)) {
      const cleanKey = k.trim().replace(/^\[|\]$/g, '');
      normalized[cleanKey] = typeof v === 'string' ? { type: 'text', value: v } : v;
    }
    fs.writeFileSync(encPath, encryptTokenVault(normalized, passphrase));
    console.log(`Imported ${Object.keys(normalized).length} token(s) into ${encPath}`);
    return;
  }

  if (cmd === 'hydrate') {
    const inputDocx = args[2];
    const outputDocx = args[3];
    if (!inputDocx || !outputDocx) {
      console.error('hydrate requires <input.docx> and <output.docx>');
      process.exit(1);
    }
    const tokens = decryptTokenVault(fs.readFileSync(encPath), passphrase);
    const inBuf = fs.readFileSync(path.resolve(inputDocx));
    const { outputBuffer, replacedCount, unreplacedTokens } = await hydrateDocxBufferInMemory(inBuf, tokens);

    const outResolved = path.resolve(outputDocx);
    fs.mkdirSync(path.dirname(outResolved), { recursive: true });
    fs.writeFileSync(outResolved, outputBuffer);
    console.log(`Hydrated deliverable saved (${replacedCount} replacement(s), zero temp files): ${outResolved}`);
    if (unreplacedTokens.length > 0) {
      console.warn(`WARNING: Unreplaced placeholder token(s) remain in output: ${unreplacedTokens.join(', ')}`);
    }
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}

// Only execute CLI entrypoint when invoked directly
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
