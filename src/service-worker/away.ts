// The page shown where one was asked for, there is no copy of it, and the server doesn't answer. Without it the browser
// shows its own error page, and an app opened from the Home Screen has no way back from there. It looks after the
// server and opens the page once it answers.
import { UP } from '#lib/patience.ts';

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>No answer · ittracks</title>
<style>
	:root { color-scheme: light dark; }
	body { margin: 0; min-height: 100dvh; display: grid; place-content: center; padding: 24px; box-sizing: border-box; font: 1rem/1.5 system-ui, sans-serif; background: light-dark(#fafaf9, #1c1917); color: light-dark(#1c1917, #fafaf9); }
	main { max-width: 26rem; }
	h1 { font-size: 1.375rem; margin: 0 0 8px; }
	p { margin: 0 0 24px; }
	nav { display: flex; flex-wrap: wrap; gap: 12px; }
	a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 16px; border: 1px solid currentColor; border-radius: 8px; color: inherit; text-decoration: none; }
</style>
</head>
<body>
<main>
	<h1>Your ittracks server doesn’t answer</h1>
	<p>This page isn’t kept on this device. The computer ittracks runs on may be asleep, or this device isn’t connected to it. The page opens by itself once it answers.</p>
	<nav><a href="">Try again</a><a href="/">Open Today</a></nav>
</main>
<script>
	setInterval(function () {
		if (document.visibilityState !== 'visible') return;
		fetch('${UP}', { cache: 'no-store' }).then(function (r) { return r.ok && r.json(); }).then(function (a) { if (a && a.up) location.reload(); }).catch(function () {});
	}, 5000);
</script>
</body>
</html>`;

export const awayPage = () => new Response(HTML, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
