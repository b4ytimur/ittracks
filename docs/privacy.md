# Privacy

ittracks collects nothing. It has no analytics, no tracking, no ads and no account with the project. Your habits, logs and notes stay in the database on your own computer (the desktop app) or on your own server, and nothing in them is sent to the people who make ittracks.

## What connects to the internet

### The desktop app

- **The update check.** A little after it starts, and then once a day, the app asks GitHub for the newest release of ittracks on the [Releases page](https://github.com/ittracks/ittracks/releases). Like any download, the request shows GitHub your IP address and which version of the app is asking. On Windows and on a Mac, when you agree to an update, the app downloads it from the same page. [GitHub's privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement) covers what GitHub does with these requests. **Settings › This app › Check for updates** turns it off.
- **Nothing else**, unless you turn on [Say anything](#say-anything). Spell checking is off, so no dictionaries are downloaded, and the app's pages load no fonts, scripts or images from other sites. Reminders are notifications from your own computer. Links to the download page or the guide open in your own browser. **Help › Report a Problem…** saves a report on your computer and opens GitHub's new-issue page in your browser; you decide whether to attach it.

### Your own server

The server makes no connection on its own. [Say anything](#say-anything) is off until you give it a key, and the files for holding the **+** to talk are fetched only when you ask for them. If you switch on reminders in a browser, the server sends each reminder to that browser's push service, run by the browser's maker (for example Apple, Google or Mozilla), which delivers it to your device. A reminder holds the habit's name, the words you set for it and a link back to it. It is encrypted so that only your browser can read it: the push service sees only when a reminder is sent and to which browser, with this project's web address as the contact, the same for every ittracks server.

### What you connect yourself

Keys, quick-log links and AI assistants (MCP) connect to ittracks, not the other way round, and reach only what you make a key for. An AI assistant you connect sees the data it asks for; what it does with that data is covered by its maker's privacy policy.

### Say anything

**Say anything**, in the panel of a phone's **+**, is off until you put a key from Anthropic in **Settings › Other apps › Say anything**. It is the one part of ittracks that sends what you track to a company. With it on, each time you send something your computer or server asks Claude, at Anthropic, to read it. Nothing is sent before you press **Send** (or let go of the **+**), and nothing at any other time.

- **What is sent**: what you typed or dictated; the names and settings of your habits, Tasks, Areas, to-dos and what else you set up; how today stands; and what an answer needs, such as a month of one habit's logs, a statistic or a note.
- **What never is**: private habits and everything about them, your password, your keys and your backups.
- **What Anthropic does with it** is covered by its [commercial terms](https://www.anthropic.com/legal/commercial-terms) and [privacy policy](https://www.anthropic.com/legal/privacy): by default it deletes what the API gets within 30 days and trains no model on it. Your own account there may be set otherwise.
- **The key** is kept in a file beside the database (`secrets.json`) that only the server's own user can read. No backup, export or problem report has it, and no page shows it again. **Turn off Say anything** deletes it. A key check when you save it asks Anthropic for the model's name and sends nothing of yours.
- **The conversation** is held in the server's memory for 15 minutes after you last used it, and never stored. What was logged is stored like any other log.
- **Dictating** is your keyboard's own: what your phone does with your voice is up to its maker.
- **Holding the +** ([off until you turn it on](settings.md#say-anything)) sends your voice to your own server and no further. The server makes words of it itself, as you speak, and keeps no sound; only the words go to Anthropic, once you let go, as if you had typed them. Slide away first and they go nowhere. The microphone is open only while the **+** is blue or about to be. Turning it on fetches the files for it from Hugging Face, which sees your server's address and nothing of yours.

## Questions

Ask in the repository's [issues](https://github.com/ittracks/ittracks/issues).
