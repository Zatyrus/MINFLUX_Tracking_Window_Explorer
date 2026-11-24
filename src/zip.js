/* Offline ZIP writer (stored entries, UTF-8 names, CRC-32). No network/dependency.
 * Export payloads are already compressed PNGs or directly inspectable SVG/text.
 * Standard 32-bit ZIP limits are checked before writing; no silent truncation. */
(function (root) {
  "use strict";
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  function crc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function zip(entries) {
    if (entries.length > 65535) throw Error("Too many ZIP entries");
    const enc = new TextEncoder(),
      local = [],
      central = [],
      names = new Set();
    let offset = 0,
      centralSize = 0;
    for (const entry of entries) {
      if (
        !entry.name ||
        /(^\/|\\|(^|\/)\.\.(\/|$))/.test(entry.name) ||
        names.has(entry.name)
      )
        throw Error("Invalid or duplicate ZIP entry name");
      names.add(entry.name);
      const name = enc.encode(entry.name),
        data =
          typeof entry.data === "string"
            ? enc.encode(entry.data)
            : new Uint8Array(entry.data),
        crc = crc32(data);
      if (
        name.length > 65535 ||
        data.length > 0xffffffff ||
        offset + data.length + name.length + 30 > 0xffffffff
      )
        throw Error("ZIP exceeds 32-bit format limit");
      const header = new Uint8Array(30),
        h = new DataView(header.buffer);
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x0800, true);
      h.setUint16(12, 33, true); // 1980-01-01, deterministic archive timestamps
      h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true);
      h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true);
      local.push(header, name, data);
      const record = new Uint8Array(46),
        c = new DataView(record.buffer);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint16(14, 33, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true);
      c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(record, name);
      centralSize += record.length + name.length;
      offset += header.length + name.length + data.length;
    }
    if (offset + centralSize > 0xffffffff)
      throw Error("ZIP exceeds 32-bit format limit");
    const end = new Uint8Array(22),
      e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, entries.length, true);
    e.setUint16(10, entries.length, true);
    e.setUint32(12, centralSize, true);
    e.setUint32(16, offset, true);
    return new Blob([...local, ...central, end], { type: "application/zip" });
  }
  root.MFXZip = { zip, crc32 };
})(globalThis);
