import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, open, rm } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createDeflateRaw } from "node:zlib";
import { publishExclusive } from "./publish-file.js";

export type ZipEntry = { sourcePath: string; name: string };

const MAX_SIZE = 2 ** 32;
const MAX_ENTRIES = 0xffff;
const STORED_EXTENSIONS = new Set([".mp3", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".wma", ".zip"]);
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

export function crc32(bytes: Uint8Array, previous = 0): number {
  let crc = previous ^ 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// DOS timestamps use local time, two-second precision, and years 1980 through 2107.
export function dosDateTime(date: Date) {
  const year = date.getFullYear();
  const bounded = year < 1980 ? new Date(1980, 0, 1) : year > 2107 ? new Date(2107, 11, 31, 23, 59, 58) : date;
  return {
    date: ((bounded.getFullYear() - 1980) << 9) | ((bounded.getMonth() + 1) << 5) | bounded.getDate(),
    time: (bounded.getHours() << 11) | (bounded.getMinutes() << 5) | (bounded.getSeconds() >> 1),
  };
}

async function prepareEntries(entries: ZipEntry[]) {
  if (entries.length >= MAX_ENTRIES) throw new Error("A ZIP must contain fewer than 65,535 entries.");
  const seen = new Set<string>();
  let totalSize = 0;
  const prepared = [];
  for (const { sourcePath, name } of entries) {
    const path = name.replaceAll("\\", "/").normalize("NFC");
    const encoded = Buffer.from(path, "utf8");
    if (
      /^[a-z]:/iu.test(path) ||
      path.includes("\0") ||
      path.split("/").some((part) => part === "" || part === "." || part === "..") ||
      encoded.length > MAX_ENTRIES
    ) {
      throw new Error(`Invalid ZIP entry name: ${name}`);
    }
    if (seen.has(path)) throw new Error(`Duplicate ZIP entry name: ${path}`);
    seen.add(path);

    const info = await lstat(sourcePath);
    if (!info.isFile()) throw new Error(`ZIP entry is not a regular file: ${sourcePath}`);
    totalSize += info.size;
    if (totalSize >= MAX_SIZE) throw new Error("ZIP input must be smaller than 4 GiB.");
    const stored = STORED_EXTENSIONS.has(extname(path).toLowerCase());
    prepared.push({
      sourcePath,
      encoded,
      size: info.size,
      ...dosDateTime(info.mtime),
      method: stored ? 0 : 8,
      flags: stored ? 0x0800 : 0x0808,
    });
  }
  return prepared;
}

type PreparedEntry = Awaited<ReturnType<typeof prepareEntries>>[number];

// Check sizes across both reads of a stored entry and during the single deflate pass.
async function* readEntry(entry: PreparedEntry, checksum: { crc: number }): AsyncGenerator<Buffer> {
  let bytes = 0;
  for await (const chunk of createReadStream(entry.sourcePath) as AsyncIterable<Buffer>) {
    bytes += chunk.length;
    if (bytes > entry.size) throw new Error(`File changed while packaging: ${entry.sourcePath}`);
    checksum.crc = crc32(chunk, checksum.crc);
    yield chunk;
  }
  if (bytes !== entry.size) throw new Error(`File changed while packaging: ${entry.sourcePath}`);
}

function localHeader(entry: PreparedEntry, crc: number) {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(entry.flags, 6);
  header.writeUInt16LE(entry.method, 8);
  header.writeUInt16LE(entry.time, 10);
  header.writeUInt16LE(entry.date, 12);
  if (entry.method === 0) {
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(entry.size, 18);
    header.writeUInt32LE(entry.size, 22);
  }
  header.writeUInt16LE(entry.encoded.length, 26);
  return header;
}

function centralHeader(entry: PreparedEntry, crc: number, storedBytes: number, start: number) {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(entry.flags, 8);
  header.writeUInt16LE(entry.method, 10);
  header.writeUInt16LE(entry.time, 12);
  header.writeUInt16LE(entry.date, 14);
  header.writeUInt32LE(crc, 16);
  header.writeUInt32LE(storedBytes, 20);
  header.writeUInt32LE(entry.size, 24);
  header.writeUInt16LE(entry.encoded.length, 28);
  header.writeUInt32LE(start, 42);
  return header;
}

export async function createZip(destination: string, entries: ZipEntry[]) {
  const prepared = await prepareEntries(entries);
  const temporaryPath = join(dirname(destination), `.${randomUUID()}.tmp`);
  const file = await open(temporaryPath, "wx");
  let offset = 0;
  async function write(buffer: Buffer) {
    // 0xffffffff is reserved as a ZIP64 size or offset sentinel.
    if (offset + buffer.length >= MAX_SIZE - 1) throw new Error("ZIP output is too large without ZIP64.");
    await file.writeFile(buffer);
    offset += buffer.length;
  }

  try {
    try {
      const centralDirectory: Buffer[] = [];
      for (const entry of prepared) {
        const start = offset;
        const checksum = { crc: 0 };
        if (entry.method === 0) {
          // Stored entries put their CRC and sizes in the local header for reader compatibility.
          for await (const chunk of readEntry(entry, checksum)) void chunk;
        }
        await write(localHeader(entry, checksum.crc));
        await write(entry.encoded);
        const dataStart = offset;

        if (entry.method === 0) {
          const written = { crc: 0 };
          for await (const chunk of readEntry(entry, written)) await write(chunk);
          if (written.crc !== checksum.crc) throw new Error(`File changed while packaging: ${entry.sourcePath}`);
        } else {
          await pipeline(
            Readable.from(readEntry(entry, checksum)),
            createDeflateRaw(),
            new Writable({
              write(chunk: Buffer, _encoding, callback) {
                void write(chunk).then(() => callback(), callback);
              },
            }),
          );
        }

        const storedBytes = offset - dataStart;
        if (entry.method === 8) {
          const descriptor = Buffer.alloc(16);
          descriptor.writeUInt32LE(0x08074b50);
          descriptor.writeUInt32LE(checksum.crc, 4);
          descriptor.writeUInt32LE(storedBytes, 8);
          descriptor.writeUInt32LE(entry.size, 12);
          await write(descriptor);
        }
        centralDirectory.push(centralHeader(entry, checksum.crc, storedBytes, start), entry.encoded);
      }

      const directoryStart = offset;
      for (const buffer of centralDirectory) await write(buffer);
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50);
      end.writeUInt16LE(entries.length, 8);
      end.writeUInt16LE(entries.length, 10);
      end.writeUInt32LE(offset - directoryStart, 12);
      end.writeUInt32LE(directoryStart, 16);
      await write(end);
    } finally {
      await file.close();
    }

    // Publish without overwriting. Node's rename can replace an existing destination.
    await publishExclusive(temporaryPath, destination);
    return { path: destination, bytes: offset, entryCount: prepared.length };
  } finally {
    await rm(temporaryPath, { force: true });
  }
}
