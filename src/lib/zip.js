// A tiny zip writer for exports, the Claude Desktop extension and the desktop app's problem report:
// files stored as they are (no compression), which every unzip tool and Obsidian vault folder reads.
// Text files are small, so this keeps the app free of another dependency. Plain JavaScript with
// types in comments, so the desktop shell (which runs without a build step) imports the same file.

const CRC_TABLE = (() => {
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();

/** @param {Uint8Array} data */
export function crc32(data) {
	let c = 0xffffffff;
	for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

/** DOS date and time, as zip headers keep them. @param {Date} d */
function dosTime(d) {
	return {
		time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
		date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
	};
}

/** @typedef {{ name: string, text: string } | { name: string, data: Uint8Array }} ZipEntry */

/**
 * Build a zip file from names and text (UTF-8), or bytes as they are.
 * @param {ZipEntry[]} files
 * @param {Date} [when]
 * @returns {Uint8Array}
 */
export function zip(files, when = new Date()) {
	const enc = new TextEncoder();
	const { time, date } = dosTime(when);
	/** @type {Uint8Array[]} */
	const local = [];
	/** @type {Uint8Array[]} */
	const central = [];
	let offset = 0;
	for (const f of files) {
		const name = enc.encode(f.name);
		const data = 'data' in f ? f.data : enc.encode(f.text);
		const crc = crc32(data);
		const head = new Uint8Array(30 + name.length);
		const h = new DataView(head.buffer);
		h.setUint32(0, 0x04034b50, true);
		h.setUint16(4, 20, true); // version needed
		h.setUint16(6, 0x0800, true); // names are UTF-8
		h.setUint16(8, 0, true); // stored
		h.setUint16(10, time, true);
		h.setUint16(12, date, true);
		h.setUint32(14, crc, true);
		h.setUint32(18, data.length, true);
		h.setUint32(22, data.length, true);
		h.setUint16(26, name.length, true);
		head.set(name, 30);
		local.push(head, data);

		const c = new Uint8Array(46 + name.length);
		const v = new DataView(c.buffer);
		v.setUint32(0, 0x02014b50, true);
		v.setUint16(4, 20, true);
		v.setUint16(6, 20, true);
		v.setUint16(8, 0x0800, true);
		v.setUint16(10, 0, true);
		v.setUint16(12, time, true);
		v.setUint16(14, date, true);
		v.setUint32(16, crc, true);
		v.setUint32(20, data.length, true);
		v.setUint32(24, data.length, true);
		v.setUint16(28, name.length, true);
		v.setUint32(42, offset, true);
		c.set(name, 46);
		central.push(c);
		offset += head.length + data.length;
	}
	const centralSize = central.reduce((n, c) => n + c.length, 0);
	const end = new Uint8Array(22);
	const e = new DataView(end.buffer);
	e.setUint32(0, 0x06054b50, true);
	e.setUint16(8, files.length, true);
	e.setUint16(10, files.length, true);
	e.setUint32(12, centralSize, true);
	e.setUint32(16, offset, true);
	const out = new Uint8Array(offset + centralSize + 22);
	let p = 0;
	for (const part of [...local, ...central, end]) {
		out.set(part, p);
		p += part.length;
	}
	return out;
}
