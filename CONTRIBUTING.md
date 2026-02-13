# Contributing

## Development

```bash
npm install
npm run typecheck
npm test -- --run
```

For local full-stack baseline (API/worker/db), see:
- `docs/launch-pack/local-setup.md`

## Pull Requests

- Keep PRs focused and small when possible.
- Include validation steps in PR description.
- If gameplay behavior changes, include a short manual test note.

## Code Style

- TypeScript strict mode
- Prefer explicit types for public interfaces
- Keep runtime safety checks on external inputs
