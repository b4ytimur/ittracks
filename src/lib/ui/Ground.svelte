<!--
	The ground's fixed layer, under every screen of the app (EL.8). For now it holds the vignette, which darkens the page's
	corners and stays put while the dots and the grain (on body) scroll under it. It holds nothing to read, focus or
	press, so assistive tech skips it and the pointer passes through. It is the first child of .app, under everything
	inside its isolation. Its look is ground.css.
-->
<div class="ground" aria-hidden="true"><div class="vignette"></div></div>
