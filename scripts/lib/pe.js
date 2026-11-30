'use strict';

/**
 * Minimal PE reader for the payload checks.
 *
 * The Windows VST3 is verified on every host (the build runs on Windows, the
 * checks also run on macOS), so it cannot rely on `file`, `dumpbin` or `nm`.
 * This reads the headers and the export directory directly out of the bytes.
 */

function readU16(buffer, offset) {
  return buffer.readUInt16LE(offset);
}

function readU32(buffer, offset) {
  return buffer.readUInt32LE(offset);
}

/** Map an RVA to a file offset using the section table. */
function rvaToOffset(sections, rva) {
  for (const section of sections) {
    const span = Math.max(section.virtualSize, section.rawSize);
    if (rva >= section.virtualAddress && rva < section.virtualAddress + span) {
      return rva - section.virtualAddress + section.rawPointer;
    }
  }
  return null;
}

function readCString(buffer, offset) {
  const end = buffer.indexOf(0, offset);
  return buffer.toString('latin1', offset, end === -1 ? offset : end);
}

/**
 * Parse a PE image and return its machine, bitness, DLL flag and exported
 * symbol names. Throws when the file is not a valid PE image.
 */
function readPE(file) {
  const buffer = require('node:fs').readFileSync(file);
  if (buffer.length < 0x40 || buffer.toString('ascii', 0, 2) !== 'MZ') {
    throw new Error('missing MZ header');
  }

  const peOffset = readU32(buffer, 0x3c);
  if (buffer.toString('binary', peOffset, peOffset + 4) !== 'PE\0\0') {
    throw new Error('missing PE signature');
  }

  const coff = peOffset + 4;
  const machine = readU16(buffer, coff);
  const sectionCount = readU16(buffer, coff + 2);
  const optionalSize = readU16(buffer, coff + 16);
  const characteristics = readU16(buffer, coff + 18);

  const optional = coff + 20;
  const magic = readU16(buffer, optional);
  const pe32Plus = magic === 0x20b;
  if (!pe32Plus && magic !== 0x10b) throw new Error(`unknown optional header magic 0x${magic.toString(16)}`);

  // Data directories follow the fixed optional header fields.
  const directories = optional + (pe32Plus ? 112 : 96);
  const exportRva = readU32(buffer, directories);
  const exportSize = readU32(buffer, directories + 4);

  const sectionTable = optional + optionalSize;
  const sections = [];
  for (let index = 0; index < sectionCount; index += 1) {
    const header = sectionTable + index * 40;
    sections.push({
      name: readCString(buffer, header).replace(/\0+$/, ''),
      virtualSize: readU32(buffer, header + 8),
      virtualAddress: readU32(buffer, header + 12),
      rawSize: readU32(buffer, header + 16),
      rawPointer: readU32(buffer, header + 20),
    });
  }

  const exports = [];
  if (exportRva && exportSize) {
    const directory = rvaToOffset(sections, exportRva);
    if (directory === null) throw new Error('export directory RVA is outside every section');
    const nameCount = readU32(buffer, directory + 24);
    const namesRva = readU32(buffer, directory + 32);
    const names = rvaToOffset(sections, namesRva);
    if (names === null) throw new Error('export name table RVA is outside every section');
    for (let index = 0; index < nameCount; index += 1) {
      const nameRva = readU32(buffer, names + index * 4);
      const nameOffset = rvaToOffset(sections, nameRva);
      if (nameOffset === null) continue;
      exports.push(readCString(buffer, nameOffset));
    }
  }

  return {
    machine,
    pe32Plus,
    isDll: (characteristics & 0x2000) !== 0,
    sections,
    exports,
  };
}

module.exports = { readPE };
