// The page is already in the HTML (vite.config.ts writes it there); this makes its words press.
import { hydrate } from 'svelte';
import Page from './Page.svelte';

hydrate(Page, { target: document.getElementById('page')! });
