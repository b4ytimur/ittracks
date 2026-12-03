// What a page needs to switch reminders on for the device it runs on: a browser subscribes to Web
// Push with the server's key; the desktop app has one switch for this computer.
export type DeviceTarget =
	| { kind: 'webpush'; vapidKey: string }
	| {
			kind: 'host';
			on: boolean;
			/** On a Mac the person turns on Allow notifications once; the app can't see whether it is on. */
			os: 'mac' | 'windows' | 'linux';
	  };
