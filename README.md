# Margin

Margin is a pen-first brainstorming notebook. Write or sketch, tap **Send**, and keep writing while the model responds. Margin places the editable reply on the part of the canvas you sent, even after you pan. The notebook and viewport are saved in your browser.

## Use the canvas

1. Pair the notebook once using **Connection settings** and the [computer bridge](bridge/). For the ChatGPT subscription path, sign in to Codex CLI with ChatGPT on that computer and choose **Codex CLI** in Margin.
2. Write an idea or question on the canvas. Tap **Send**. The bridge sends the visible view and enabled board context to the selected model and returns the result to Margin.
3. Tap **Show answer** if you have panned away. You can edit or undo the reply.

Keep the bridge computer awake and reachable while using this version. Choosing **Anthropic API** explicitly uses separate API billing.

## Run locally

Use Node 22.13 or later. Run `npm ci`, `npm test`, and `npm run dev`. Use `npm run build` for the production frontend. Serve the built assets at the root of your chosen origin. For a hosted notebook, set `MARGIN_ORIGIN` on your bridge to the notebook's HTTPS origin.

## Chat-initiated connector experiment

The `connector/` folder contains the previous pilot. Its MCP tools serve a shared view to a chat and accept a reply from that chat. The notebook's Send action uses the direct computer connection.
