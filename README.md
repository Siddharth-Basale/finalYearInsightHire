# FinalYear Main Workspace

Unified commands to set up and run all three projects:

- `aimockinterview`
- `module1`
- `meeting-janus`

## Quick Start

From repository root (`FinalYear-main`):

1. One-time setup (or whenever dependencies change):
   - `npm run setup:all`
2. Start everything for development:
   - `npm run dev:all`

## What `setup:all` does

- Runs `npm install` in:
  - repository root (`FinalYear-main`)
  - `aimockinterview`
  - `module1`
  - `meeting-janus`
- Uses `uv` for Python environments and dependency installs in:
  - `module1/py-backend`
  - `meeting-janus/pybackend`

## Troubleshooting

- `python` not found:
  - Install Python 3 and ensure `python` works in PowerShell.
- `uv` not found:
  - Install `uv` and ensure `uv` works in PowerShell.
- PowerShell execution policy error:
  - The root script uses `-ExecutionPolicy Bypass` for this command only.
- Port conflicts:
  - `module1` uses `8000` (py), plus its frontend/backend ports.
  - `meeting-janus` uses `8004` (py), plus its frontend/backend ports.
  - stop previous dev servers before running `npm run dev:all`.
