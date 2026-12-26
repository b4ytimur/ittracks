# Landing page

One static page that says what ittracks is, and changes the way the app does: every dashed word is one to press. The app never loads this folder, and the Docker image and the desktop app leave it out.

```sh
npm run site        # open it, and see changes as you make them
npm run site:check  # type check
npm run site:build  # write site/dist: plain HTML that reads without its script
```

- **Themes** come from the app (`src/lib/themes`, `src/tokens.css`), so a changed theme changes the page.
- **What it says about the app** is in `facts.ts`, and `facts.test.ts` checks it against the app: the number of themes and card types, the kinds of field, the names of features, the words of Today's sentence, the formulas. The tests can't read the prose: look at the notes in `parts/Get.svelte` when the apps get signed, when the first version that isn't a preview is out, or when assistants on the web can connect.
- **Links** all start from `homepage` in `package.json` (`links.ts`). When the repository moves, change it there.
- It loads nothing from other sites, sets no cookies and counts no visits.

## Putting it online

In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**, then run the **Site** workflow once from the **Actions** tab. From then on each change on `main` updates it. Until then the workflow only checks and builds. It works at any address, a domain of its own included.
