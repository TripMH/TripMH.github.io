# TripMH v53 release verification

- Chrome visual and functional checks used 320px and 390px mobile emulation and a desktop viewport. The header, last item, add-item control and legal footer were visible at the intended ends of the page. Both jump buttons, touch-layout rendering and absence of page-level horizontal overflow were checked.
- Local app: existing browser data, offline reload, offline edit persistence and CSV import. Service worker startup was verified on localhost after the app shell had loaded online once.
- Firebase emulator: 22 allow/deny assertions with dummy identities, validating UID-only trip and legacy reads, write revisions, no list, no cross-user admin trip access, and separate admin access to site designs.
- Integrated browser + emulator: separate workspaces, named-account claim, explicit backup opt-in, compressed backup round trip, offline account reload with pending edits, reconnect upload, same-UID restore, multi-device revision conflict, download of the pre-restore local copy, explicit replacement, protection against an older tab overwriting another tab's data, legacy import, and a manager editing a different user's design without trip access. Cloud design stripped raw HTML/JS/CSS fields. No unhandled browser page errors in the final test run.
- Original CSV RAR in the archive is byte-identical to the source. Source JS syntax and final ZIP integrity were checked.
- Unverified: production Firebase configuration and deployed rules, actual Google OAuth popup against the site's domain, and real iOS/Safari/PWA install behavior. No live site, account or Firebase resources were changed.

Run `npm ci` and `npm test` inside `qa/` to reproduce. The test server injects only loopback emulator settings and dummy sign-ins for the isolated `demo-tripmh` project. None of that test setup is in the deployed application flow.
