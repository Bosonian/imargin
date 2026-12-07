# Margin AI bridge

On macOS, Linux or Windows with WSL, install Node.js 22+ and one of the following. Use a current Codex CLI signed in with `codex login`, Claude Code signed in with `claude auth login`, or a server-side `ANTHROPIC_API_KEY`. For WSL run Node, the CLI and the local connectivity test in the same Linux environment.

1. Extract the ZIP on your computer. In that folder run `node margin-bridge.mjs`. Leave the terminal open. It prints a pairing token and binds to 127.0.0.1:3737. Each restart generates a new token. To keep one, supply a random MARGIN_TOKEN of at least 24 characters in your local environment.
2. For tablet access, sign in to the same private Tailscale network on the computer and tablet. On the computer run `tailscale serve 3737`. Use the HTTPS URL it prints. Keep this tailnet-only and leave Funnel off. On WSL, confirm the Windows host can open http://127.0.0.1:3737 before running Serve on Windows.
3. On the tablet open Margin, open **Connection settings**, and enter that HTTPS address, the token, and the backend. Tap **Pair bridge**, then **Send**. Allow local network access if the browser asks. The bridge sends the PNG to the selected provider. Use non-confidential notes.
4. If the hosted browser blocks the connection, open the private Tailscale URL directly in Safari or Chrome. For this fallback, restart the bridge with MARGIN_PRIVATE_ORIGIN set to that exact HTTPS origin (without a trailing slash). It serves the included Margin.html at the root and accepts requests from that origin. Re-enter the printed token. Each browser origin has its own saved notebook.
5. For a computer-only test, visit http://127.0.0.1:3737 and use that address for pairing. Stop the bridge with Ctrl+C.

The application adds the reply as editable blue text below the captured content. Show answer finds it after you pan away. Undo removes the insertion. Keep the computer awake while asking. A status check verifies the configured key or CLI login state; the provider checks credentials again when answering.

The Anthropic API defaults to claude-sonnet-4-6. Change ANTHROPIC_MODEL on the bridge to override. For standard Sonnet 4.6 requests, the client displays an estimated USD amount from the API's actual input and output token counts at $3 and $15 per million respectively. Subscription usage depends on the CLI account. Pricing: https://platform.claude.com/docs/en/about-claude/pricing

CLI requests use a disposable working directory and a fixed noninteractive prompt. Codex requires support for --ignore-user-config, --ephemeral, read-only sandboxing and the disabled tool flags. Claude requires --safe-mode, --tools, --strict-mcp-config, and stream-json input. CLI versions without the required flags should be updated. Antigravity is not enabled. The bridge does not log page images or answers.

## Fast and Thinking

Use the model selector along the bottom of the board. Default keeps the existing provider configuration. For Codex, Fast uses gpt-5.4-mini with low reasoning effort and Thinking uses gpt-5.4 with high reasoning effort. Set MARGIN_CODEX_FAST_MODEL or MARGIN_CODEX_THINKING_MODEL on the Mac to choose another supported vision model. Claude Code uses Haiku or Sonnet with high effort for Thinking. The API uses Haiku 4.5 or Sonnet 4.6 with adaptive thinking. Model access depends on your account.

To upgrade an existing Mac installation, back up the runtime script, replace margin-bridge.mjs from this package, and restart the bridge with the existing launcher and environment. If the launcher generates a new token, pair the tablet with the new token. Existing Tailscale Serve routing can stay in place.
