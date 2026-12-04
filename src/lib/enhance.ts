// SvelteKit's enhance, with the result applied to the page the form is on. Since SvelteKit 3 an
// enhanced form follows its result to the page its action names, as a browser would: `?/skip` on
// `/?day=…` lands on `/`, and a form that posts to another page opens that page. Here a form
// stays where it is, refreshed, and only a redirect moves on. A callback can still pass
// `navigate: true` to `update` for the other behaviour.
import { enhance as kitEnhance, type SubmitFunction } from '$app/forms';

export function enhance(form: HTMLFormElement, submit: SubmitFunction = () => {}) {
	return kitEnhance(form, async (input) => {
		const after = await submit(input);
		return async (opts) => {
			const update: typeof opts.update = (o) => opts.update({ navigate: false, ...o });
			if (after) await after({ ...opts, update });
			else await update();
		};
	});
}
