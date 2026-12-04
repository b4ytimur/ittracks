// The one definition of how the desktop shell and the server talk: types and constants only, no
// imports from either side. The shell runs the server in a utility process and they exchange these
// messages over its MessagePort; everything else goes over HTTP.
//
// server -> shell   ServerMsg       shell -> server   ShellMsg
//
// The wrapper (the utility process's entry) is the server process's composition root: it hands the
// server a HostPort (below) before the server starts, so server code never touches Electron.

/** The shell's quit timing: close windows, ask the server to quit, kill it if it hangs. Worst case 12 s. */
export const QUIT = { windowsMs: 2_000, serverMs: 8_000, killAfterMs: 10_000 } as const;
/** The shell's exit code: clean only after the server exited by itself; killed after the shell had to kill it. */
export const EXIT = { clean: 0, killed: 3 } as const;
/** How long the desktop's boot-seeded session lasts. Every boot replaces it, so this only has to outlast one run. */
export const LOCAL_SESSION_MS = 10 * 365 * 86_400_000;

/** Where a boot stopped. The shell picks the dialog from the stage and the code. */
export type FatalStage = 'lock' | 'listen' | 'open' | 'migrate' | 'native' | 'boot';

/** A reminder or a test notification: what a browser's push and the shell's Notification both show. */
export interface PushMessage {
	title: string;
	body: string;
	url: string;
	tag?: string;
	/** Lets the notification act on this Occurrence: Done, Minimum, Snooze. */
	occurrenceId?: string;
	actions?: { action: string; title: string }[];
}

/** Work the shell does for the server, each with the server stopped where it touches the data files. */
export type HostCall =
	/** A copy Settings › Backups listed (the server found its path by name), or null for the shell's own picker. */
	| { name: 'restoreBackup'; file: string | null }
	/** Shows a file or folder in Finder, Explorer or the file manager. */
	| { name: 'revealPath'; path: string }
	/** Deletes everything the app keeps on this computer, after the shell's own confirmation, and quits. `copies`: folders automatic copies go to. */
	| { name: 'deleteAllData'; copies: string[] };

/** What restoreBackup and deleteAllData answer. */
export type CallResult = 'applied' | 'cancelled';

export type ServerMsg =
	| { type: 'ready'; origin: string; schema: number }
	| { type: 'fatal'; stage: FatalStage; code?: string; message: string }
	| { type: 'notify'; msg: PushMessage }
	/** Why the server must keep running with no window open; [] = the app may quit with its last window. */
	| { type: 'keepAlive'; reasons: string[] }
	/** What Settings sets for the shell, sent at every start and on every change. */
	| { type: 'prefs'; checkUpdates: boolean }
	| { type: 'call'; id: number; call: HostCall };

export type ShellMsg =
	| { type: 'quit'; timeoutMs: number }
	| { type: 'reply'; id: number; ok: true; value: unknown }
	| { type: 'reply'; id: number; ok: false; error: string };

/** The server's side of the port, as the wrapper hands it over. Absent when no shell runs the server (Docker, tests). */
export interface HostPort {
	send(msg: ServerMsg): void;
	/** Runs a call in the shell and resolves with its reply. */
	call(call: HostCall): Promise<unknown>;
	/** Boot hands over how to stop the server; on `quit` the wrapper runs it and waits for it before exiting. */
	onQuit(stop: () => Promise<void>): void;
}

/** Where the wrapper puts the HostPort for the server to find: one well-known global, set before the server is imported. */
export const HOST_PORT = Symbol.for('ittracks.hostPort');

/** The HostPort, if a shell runs this server. */
export const hostPort = (): HostPort | null => ((globalThis as Record<symbol, unknown>)[HOST_PORT] as HostPort | undefined) ?? null;
