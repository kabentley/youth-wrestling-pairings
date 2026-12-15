# Contributing

Thanks for helping improve Wrestling Scheduler! Please follow these steps when contributing:

1. **Pick an issue** or file to work on, open conversations (issues or discussions) if you need clarification.
2. **Set up locally** using the [README](README.md#local-setup). Use npm with the committed `package-lock.json`.
3. **Branch from `master`** and make focused commits; include a summary of your changes and the reasoning behind design decisions.
4. **Document your work**: update relevant fixtures, components, or README sections when behavior changes.
5. **Validate your changes** with `npm run lint` and relevant tests. Use `npm test` for unit tests and `npm run test:e2e` for browser workflows. For documentation-only changes, check links and verify commands against the source. Explain any known deviations in the PR description.
6. **Push and submit a PR** targeting `master` with a clear title, description, testing notes, and any open questions.

If your contribution touches data formats, fixtures, or APIs, add regression tests or update existing ones when feasible so regressions are detectable in CI.
