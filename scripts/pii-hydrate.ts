/**
 * Local-only AES-256-GCM PII Vault & .docx Placeholder Hydrator.
 *
 * ZERO network calls, ZERO LLM calls, ZERO plaintext PII written to disk.
 *
 * Usage (PowerShell):
 *   $env:LAVERN_PII_KEY = "your-passphrase"
 *   npx tsx scripts/pii-hydrate.ts init "C:\path\to\Matter1"
 *   npx tsx scripts/pii-hydrate.ts hydrate "C:\path\to\Matter1" "input.docx" "output.docx"
 *
 * Supported placeholder types (unlimited entries):
 *   - text          (dynamic length, 512+ chars / unbounded)
 *   - date          (ISO input formatted per `format`: YYYY-MM-DD | MM/DD/YYYY | MMMM D, YYYY)
 *   - address_block (verbatim multiline preservation via Word <w:br/> tags)
 *   - image         (local image path reference for manual/future XML media embedding)
 */

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { execFileSync } from 'node:child_process';

type TokenField =
  | { type: 'text'; value: string }
  | { type: 'date'; value: string; format?: 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'MMMM D, YYYY' }
  | { type: 'address_block'; value: string }
  | { type: 'image'; path: string };

type TokenFile = Record<string, TokenField>;

const ALGO = 'aes-256-gcm';

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return crypto.scryptSync(passphrase, salt, 32);
}

function encryptJson(data: TokenFile, passphrase: string): Buffer {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(passphrase, salt);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data, null, 2), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('LVN1'), salt, iv, tag, ciphertext]);
}

function decryptJson(buf: Buffer, passphrase: string): TokenFile {
  if (buf.subarray(0, 4).toString('ascii') !== 'LVN1') {
    throw new Error('Invalid tokens.enc header.');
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
    // Preserve exact line breaks inside Word XML runs
    return field.value.split(/\r?\n/).map(escapeXml).join('</w:t><w:br/><w:t xml:space="preserve">');
  }
  return `[IMAGE: ${escapeXml(path.basename(field.path))}]`;
}

function main(): void {
  const [cmd, matterRoot, inputDocx, outputDocx] = process.argv.slice(2);
  const passphrase = process.env.LAVERN_PII_KEY;
  if (!cmd || !matterRoot || !passphrase) {
    console.error('Usage:');
    console.error('  $env:LAVERN_PII_KEY="..."');
    console.error('  npx tsx scripts/pii-hydrate.ts init "<MatterRoot>"');
    console.error('  npx tsx scripts/pii-hydrate.ts hydrate "<MatterRoot>" "<input.docx>" "<output.docx>"');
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
    fs.writeFileSync(encPath, encryptJson(template, passphrase));
    console.log(`Created encrypted vault: ${encPath}`);
    return;
  }

  if (cmd === 'hydrate') {
    if (!inputDocx || !outputDocx) {
      console.error('hydrate requires <input.docx> and <output.docx>');
      process.exit(1);
    }
    const tokens = decryptJson(fs.readFileSync(encPath), passphrase);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavern-docx-'));
    try {
      const zipCopy = path.join(tmpDir, 'in.zip');
      fs.copyFileSync(path.resolve(inputDocx), zipCopy);
      const extractDir = path.join(tmpDir, 'unpacked');
      execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipCopy}' -DestinationPath '${extractDir}' -Force`]);

      const wordDir = path.join(extractDir, 'word');
      for (const file of fs.readdirSync(wordDir)) {
        if (!file.endsWith('.xml')) continue;
        const xmlPath = path.join(wordDir, file);
        let xml = fs.readFileSync(xmlPath, 'utf8');
        for (const [key, field] of Object.entries(tokens)) {
          const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const pattern = new RegExp(`\`?\\[${escaped}\\]\`?`, 'g');
          xml = xml.replace(pattern, renderTokenXml(field));
        }
        fs.writeFileSync(xmlPath, xml, 'utf8');
      }

      const outZip = path.join(tmpDir, 'out.zip');
      execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${extractDir}\\*' -DestinationPath '${outZip}' -Force`]);
      fs.mkdirSync(path.dirname(path.resolve(outputDocx)), { recursive: true });
      fs.copyFileSync(outZip, path.resolve(outputDocx));
      console.log(`Hydrated deliverable saved: ${path.resolve(outputDocx)}`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}

main();
