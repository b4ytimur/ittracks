# Privacy

ittracks collects nothing. It has no analytics, no tracking, no ads and no account with the project. Your habits, logs and notes stay in the database on your own computer (the desktop app) or on your own server, and nothing in them is sent to the people who make ittracks.

## What connects to the internet

### The desktop app

- **The update check.** A little after it starts, and then once a day, the app asks GitHub for the newest release of ittracks on the [Releases page](https://github.com/b4ytimur/ittracks/releases). Like any download, the request shows GitHub your IP address and which version of the app is asking. On Windows and on a Mac, when you agree to an update, the app downloads it from the same page. [GitHub's privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement) covers what GitHub does with these requests. **Settings › This app › Check for updates** turns it off.
- **Nothing else.** Spell checking is off, so no dictionaries are downloaded, and the app's pages load no fonts, scripts or images from other sites. Reminders are notifications from your own computer. Links to the download page or the guide open in your own browser. **Help › Report a Problem…** saves a report on your computer and opens GitHub's new-issue page in your browser; you decide whether to attach it.

### Your own server

The server makes no connection on its own. If you switch on reminders in a browser, the server sends each reminder to that browser's push service, run by the browser's maker (for example Apple, Google or Mozilla), which delivers it to your device. A reminder holds the habit's name, the words you set for it and a link back to it. It is encrypted so that only your browser can read it: the push service sees only when a reminder is sent and to which browser, with this project's web address as the contact, the same for every ittracks server.

### What you connect yourself

Keys, quick-log links and AI assistants (MCP) connect to ittracks, not the other way round, and reach only what you make a key for. An AI assistant you connect sees the data it asks for; what it does with that data is covered by its maker's privacy policy.

## Questions

Ask in the repository's [issues](https://github.com/b4ytimur/ittracks/issues).
