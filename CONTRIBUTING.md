# Contributing

Thanks for helping improve the platform. This file covers the project vision,
how maintainers and contributors divide responsibilities, and how to get your
work in.

## The vision: what gets accepted

The platform is an adaptive, local-first ear training tool for audio engineers.
A feature belongs here only if it:

- Advances measurable ear-training outcomes for audio engineers across the
  seven domains (EQ, dynamics, spatial, level/loudness, and related)
- Stays local-first: no accounts, no servers, no analytics, no cloud sync.
  Training data belongs in the user's browser and nowhere else
- Produces deterministic, calibrated audio through the professional playback
  path (AudioWorklet/WASM DSP, 48/96 kHz), with compatibility mode as fallback
- Meets the accessibility bar: WCAG 2.1 AA, keyboard operable, screen-reader
  friendly (see docs/accessibility.md)
- Fits the performance budgets enforced by `npm run build`

Proposals that require a backend, accounts, or sending training data anywhere
are out of scope by design, no matter how good the idea is. When in doubt,
open a feature request and let maintainers check it against this list.

Use the domain terminology from [GLOSSARY.md](GLOSSARY.md) in issues, PRs, and
code.

## Roles

### Contributors

Contributors file issues, fix bugs, and implement accepted features.

- File issues with the matching template (see below)
- Pick up work labeled `good first issue` or `help wanted`
- Claim an issue by commenting before you start. The maintainer queue also
  runs automated agent sessions on issues marked `ready-for-agent`, so
  claiming avoids duplicate work. If you want an issue marked
  `ready-for-agent`, comment to claim it and a maintainer will relabel it to
  `ready-for-human`
- One PR per issue, referencing the issue number
- Cover the issue's acceptance criteria with tests. CI runs lint, formatting,
  typecheck, unit tests, E2E tests, PWA tests, and budget checks; your PR must
  pass all of it
- Contributors do not change vision-level decisions, add networked features,
  or edit ADRs. Propose changes through an issue instead

### Maintainers

Maintainers own direction and quality, and coordinate contributors.

- Triage every new issue into the canonical state labels: `needs-triage`,
  `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix` (see
  docs/agents/triage-labels.md). State labels are maintainer-controlled
- Apply kind labels (`bug`, `enhancement`, `good first issue`, `help wanted`)
  so contributors can find claimable work
- Gate feature requests against the vision: accept, reject, or split into
  spec questions when the design is unknown
- Review and merge PRs, holding the tests, accessibility, and budget bars
- Promote settled spec questions into ADRs in docs/adr/
- Manage releases and deployment

## Filing issues

Blank issues are disabled. Use the template that fits, in
`.github/ISSUE_TEMPLATE/`:

| Template | Use it when |
| --- | --- |
| Bug report | The app is wrong: crashes, errors, incorrect behavior |
| Performance issue | The app is slow, janky, glitching, or too heavy |
| Feature request | You want new or changed functionality and the shape is clear |
| Spec question | An open design question that needs investigation before work can start |

Not sure between bug and performance? Pick bug report. Triage re-routes if
performance fits better.

Spec questions are usually filed by maintainers while planning. If you are a
contributor with a feature idea that is not fully formed, file a feature
request anyway with what you know: triage will ask for what is missing.

## Fixing a bug or building a feature

1. Find or open the issue and claim it by commenting
2. Set up the dev environment with `npm ci` and `npm run dev` (see
   [README.md](README.md))
3. Branch off main as `fix/...` or `feat/...`. If you do not have write
   access, fork the repo, push your branch there, and open the PR against this
   repository
4. Implement, with tests covering the acceptance criteria
5. Run the checks locally: `npm run lint`, `npx tsc --noEmit`,
   `npm run test -- --run`
6. Open the PR. CI must be green before review

## License

By contributing you agree that your contributions are licensed under the
[GNU General Public License v3.0](LICENSE), the project's license.
