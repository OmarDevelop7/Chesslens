# Reporting a security issue

Open a [private security advisory](https://github.com/OmarDevelop7/Chesslens/security/advisories/new)
on the repository. Please do not open a public issue for a security problem, and please do not include
a working exploit in a public report.

## What to expect

- An acknowledgement within **72 hours**.
- An assessment - affected versions, whether it is exploitable, what it would take - within **7 days**.
- A fix in the next release for anything exploitable, with credit in the release notes unless you ask
  to stay anonymous.

## Supported versions

Only the latest release is supported.

| Version | Supported |
| --- | --- |
| 4.2.x | yes |
| 4.1.x and older | no - update to the latest release |

## Scope

In scope: the app's local server (token handling, host and origin checks, the request size caps, the
two allow-listed upstream hosts), the encrypted library on disk (key handling, the file format, the
backup and restore paths), the renderer's isolation (context isolation, the CSP, the sandbox), and
anything that lets a page or a file the user opens run code or reach data it should not.

Out of scope: the installers not being code-signed (a cost decision, documented in the README), a
local attacker who can already run code as the user, and the third-party components listed in
NOTICE.md - report those upstream.
