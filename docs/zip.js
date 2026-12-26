const table = Uint32Array.from({length:256}, (_, n) => {
  for (let i=0; i<8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});

function crc32(data) {
  let crc = -1;
  for (const byte of data) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
  return ~crc >>> 0;
}

function record(...fields) {
  const length = fields.reduce((n, field) => n + (Array.isArray(field) ? 4 : 2), 0);
  const view = new DataView(new ArrayBuffer(length));
  let offset = 0;
  for (const field of fields) {
    if (Array.isArray(field)) {
      view.setUint32(offset, field[0], true);
      offset += 4;
    } else {
      view.setUint16(offset, field, true);
      offset += 2;
    }
  }
  return view.buffer;
}

// ZIP32 with UTF-8 paths and a fixed DOS date. Bracketed fields are 32-bit.
export async function zip(files, signal) {
  const parts = [], directory = [];
  let offset = 0, length = 0;
  for (const {data, path, mode} of files) {
    signal.throwIfAborted();
    const name = new TextEncoder().encode(path);
    if (name.length > 65535) throw new Error("Path too long for ZIP.");
    let payload = data;
    if (data.length > 128 && typeof CompressionStream !== "undefined") {
      let encoder;
      try { encoder = new CompressionStream("deflate-raw"); } catch { /* Store uncompressed. */ }
      if (encoder) {
        const stream = new Blob([data]).stream().pipeThrough(encoder, {signal});
        const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
        if (compressed.length < data.length) payload = compressed;
      }
    }
    const common = [20, 0x800, payload === data ? 0 : 8, 0, 33,
      [crc32(data)], [payload.length], [data.length], name.length, 0];
    const local = record([0x04034b50], ...common);
    const central = record([0x02014b50], 0x314, ...common, 0, 0, 0,
      [parseInt(mode, 8) << 16], [offset]);
    parts.push(local, name, payload);
    directory.push(central, name);
    length += central.byteLength + name.length;
    offset += local.byteLength + name.length + payload.length;
  }
  const end = record([0x06054b50], 0, 0, files.length, files.length, [length], [offset], 0);
  return new Blob([...parts, ...directory, end], {type:"application/zip"});
}
