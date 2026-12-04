# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

The Windows installer is signed this way once SignPath Foundation has accepted the project. Until then releases are unsigned, and [Desktop app](desktop.md) says how to open them.

## What is signed

- The Windows installer, `ittracks-<version>-win-x64.exe`, and the ittracks program files it installs.
- They are built by the [release workflow](../.github/workflows/release.yml) on GitHub Actions, from this repository's source at the release's tag. Nothing built elsewhere is signed.
- Files from other projects that ship inside the app, such as Electron's libraries and prebuilt native modules, are not signed with this certificate. They stay as their makers published them.
- The Mac app is ad-hoc signed only, and the Linux packages are not signed.

## Team roles

- Committers and reviewers: [b4ytimur](https://github.com/b4ytimur). Changes from anyone else, such as pull requests, are reviewed before they are merged.
- Approvers: [b4ytimur](https://github.com/b4ytimur). Every signing request is approved by hand.

## Privacy

ittracks collects nothing. The desktop app's update check asks GitHub for the newest release, and can be turned off in Settings. The Windows installer says so before it installs, and links the privacy statement. [Privacy](privacy.md) lists everything that connects to the internet.
