// The shell's and the server's log files: one line per call, with the time, and the home folder
// written as ~ so a log can be shared without the person's user name. Each file rolls over at
// maxBytes into <name>.1.log, so the logs never take more than twice that.
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * A line as it is written: the time, then the text with the home folder replaced.
 * @param {string} text @param {string} home @param {Date} [at]
 */
export function logLine(text, home, at = new Date()) {
	const tidy = home ? text.split(home).join('~') : text;
	return `${at.toISOString()} ${tidy}\n`;
}

/**
 * @param {string} file  e.g. <logs>/main.log
 * @param {{ home: string, maxBytes?: number, echo?: boolean }} o  echo: also print it (development)
 * @returns {(text: string) => void}
 */
export function openLog(file, { home, maxBytes = 5 * 1024 * 1024, echo = false }) {
	let size = 0;
	try {
		mkdirSync(dirname(file), { recursive: true });
		size = statSync(file).size;
	} catch {
		// A new file.
	}
	return (text) => {
		if (echo) console.log(text);
		const line = logLine(text, home);
		try {
			if (size + line.length > maxBytes) {
				renameSync(file, file.replace(/\.log$/, '.1.log'));
				size = 0;
			}
			appendFileSync(file, line);
			size += Buffer.byteLength(line);
		} catch {
			// A log that can't be written must not stop the app.
		}
	};
}
