// Enter in a box of a long form goes no further than the box: the form's Save is pressed, never reached by Enter, so
// a half-made habit or Task isn't saved by a name typed and confirmed. An attachment: {@attach keepEnter}.
export function keepEnter(form: HTMLFormElement) {
	const stop = (e: KeyboardEvent) => {
		const el = e.target as HTMLElement;
		if (e.key === 'Enter' && el instanceof HTMLInputElement && !['submit', 'button', 'checkbox', 'radio'].includes(el.type)) e.preventDefault();
	};
	form.addEventListener('keydown', stop);
	return () => form.removeEventListener('keydown', stop);
}
