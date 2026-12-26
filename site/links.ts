// Where the page's links go. All of them start from package.json's homepage, so a move of the repository is one change.
import { homepage } from '../package.json';

export const REPO = homepage.replace(/\/$/, '');
const doc = (name: string) => `${REPO}/blob/main/docs/${name}`;

export const LINKS = {
	source: REPO,
	/** Not /releases/latest: GitHub leaves previews out of it, and until 1.0.0 every release is one. */
	releases: `${REPO}/releases`,
	guide: doc('README.md'),
	install: doc('desktop.md'),
	server: doc('private-server.md'),
	assistant: doc('integrations.md#ai-assistants-mcp'),
	privacy: doc('privacy.md')
};
