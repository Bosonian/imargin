# Margin
Margin is a pen-first brainstorming notebook. Draw with a stylus, pan with a finger, and share the visible canvas with your chat. A reply arrives as editable text, arrows, lines, or shapes. The notebook and its viewport are saved in the browser.

## Run locally
Use Node 22.13 or later. Run `npm ci`, `npm test`, then `npm run dev`. Use `npm run build` for the production frontend. Copy `.env.example` to `.env.local` and set your connector origin to enable subscription mode. Serve the built assets at the root of your chosen origin.

## Try a subscription
1. Open Connection settings → Answer using → My AI subscription → Pair this notebook. Sign in as the configured pilot owner, then select Connect this notebook.
2. Copy the private connector URL. In Claude, open Customize → Connectors → Add → Add custom connector. In Gemini, use the web app’s Settings → Connected Apps → Add a custom app. Google currently limits custom apps to US users aged 18+ with an English-language personal account and History on. In ChatGPT, open Plugins → + → Add custom MCP server, create the plugin, install it, and select it with @ in a new chat. Account and workspace policies apply. Select no additional authentication if the client asks. The URL itself grants access. Set the model in the chat.
3. In Margin, write an idea, circle it, and tap Share view. In your connected chat, ask “Read my Margin canvas and draw two labeled branches from the circled idea. Send the drawing back to Margin.” Approve the tool call if asked. Return to the notebook.
4. Pan while waiting, then use Show answer to find the original location. Reload the notebook to check persistence. Share a fresh view for each new request.

Pairing issues a one-hour link. Renewing it invalidates earlier links. Only the current shared view is available to linked clients. Use one provider per turn. The first accepted reply wins. The connector replaces the image with the reply on acceptance. Canceling a share clears the active view. Expired data becomes inaccessible and is overwritten on the next pairing. The board context setting controls whether previous turns accompany the active view.

## Connector
`connector/worker.mjs` is a Cloudflare-compatible Worker with an R2 binding named `BUCKET`. The hosted pilot uses ChatGPT Sites to authenticate the notebook owner. Deploy behind a trusted identity gateway that supplies and protects `oai-authenticated-user-email`. A standalone Workers deployment needs its own trusted owner authentication. Set `MARGIN_TESTER_EMAIL` privately at deployment and `NOTEBOOK_ORIGIN` to the notebook's HTTPS origin. Never accept a client-supplied identity header on an unprotected Worker.

The pilot keeps one active pairing in the bucket. The editor credential can share or clear the current view. The separate chat credential is restricted to the two MCP tools, `read_canvas` and `draw_on_canvas`. Draw requests carry a request ID so late replies cannot attach to a replacement view. Credentials are generated at pairing time. No provider API key is required. Each provider controls connector availability, model choice, and tool approvals.

The existing [computer bridge](bridge/) is an alternative transport. To run it against a hosted notebook, set `MARGIN_ORIGIN` to the notebook origin. Generated offline HTML and device-specific handoff archives are distributed separately.
