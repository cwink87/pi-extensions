# Releasing

Use this checklist before tagging a release.

1. Ensure the working tree is clean and `package.json` matches the newest `CHANGELOG.md` heading.
2. Run `npm run release:check` (verify plus `npm run eval -- --runs 3`). Eval uses environment credentials or `--auth-from <path>` / `PI_EVAL_AUTH_FROM` for an existing `auth.json`.
3. Review `.eval/latest.md`: all runs should pass with optimal tool calls. Fix failures or avoidable extra/unrelated calls and rerun.
4. For any residual eval failure caused by genuine model variance, rerun to establish the pattern and note the evidence in the release commit or tag message.
5. Commit and push `main`; the pre-push hook runs `npm run verify`.
6. Create and push an annotated tag:
   ```bash
   git tag -a vX.Y.Z -m "Release X.Y.Z"
   git push origin vX.Y.Z
   ```
7. Optionally verify installation from the tag in an isolated agent directory:
   ```bash
   tmp=$(mktemp -d)
   pi --agent-dir "$tmp" install git:github.com/cwink87/pi-extensions@vX.Y.Z
   pi --mode rpc --offline --agent-dir "$tmp" --no-session
   ```
   Send `{"type":"prompt","message":"/todos"}` over RPC and expect the `No todos` notification.
