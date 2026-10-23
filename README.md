# Scopey

Caido plugin for generating target scopes and enforcing security testing requirements from the Intigriti Researcher API or raw copy-pasted program rules.

## Features

- **Intigriti Researcher API Sync**: Browse and import programs directly via `/external/researcher/v1/programs`, extracting in-scope (`allowlist`) and out-of-scope (`denylist`) assets along with Rules of Engagement.
- **Copy/Paste Generator**: Parse raw scope lists, Markdown Rules of Engagement, or JSON into normalized Caido host globs and testing requirements.
- **Requirement Enforcement**:
  - **Scopes**: One-click push of `allowlist` and `denylist` globs to Caido Scopes.
  - **Custom Headers & User-Agent**: Interpolates `{username}` placeholders and creates scoped Caido Match & Replace rules.
  - **Rate Limiting (RPS) & Traffic Monitor**: Tracks live in-scope RPS, missing headers/User-Agent, and optionally logs Caido Findings on RoE violations.
  - **HTTPQL Filters**: Generates reusable Caido Filter presets for target scopes and testing checklist items.

## Roadmap

- **HackerOne API & Burp Project Config Import**: Direct program sync and structured JSON scope import.
- **Bugcrowd & YesWeHack Integrations**: Automated target, tier, and RoE synchronization.
- **Auto-Sync & Scope Diffing**: Detect newly added or removed program assets across versions.

## Development

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm build
```

Install the generated package from `dist/plugin_package.zip` in Caido.

