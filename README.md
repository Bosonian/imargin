# Margin

Margin is a pen-first brainstorming notebook. Write or sketch, tap **Send**, and keep writing while the model responds. Margin places the editable reply on the part of the canvas you sent, even after you pan. The notebook and viewport are saved in your browser.

## Installed iPad app

The iPad target bundles the same canvas and runs ChatGPT plan authorization and inference on the iPad. After initial consent, tapping **Send** captures the visible view, asks the model, and draws its answer. The website and installed app have separate local notebooks.

On a Mac with Xcode, Node 22.13+ and XcodeGen installed, run `bash ios/prepare.sh`, then `open ios/Margin.xcodeproj`. In Xcode select the Margin target, choose your development team under Signing & Capabilities, select your paired iPad, and run. Use a unique bundle identifier if your signing team requires it. On the iPad, write a sample idea, tap Send, and choose **Continue with ChatGPT** if prompted. Grant ChatGPT plan usage. In settings you can select an account-available model or sign out.

The native client uses a loopback callback, PKCE, verified OpenID identity, and iOS Keychain. It calls the public Responses endpoint with the user's plan authorization. Account and model eligibility are controlled by OpenAI. Physical-device OAuth and inference require a signed-in tester. [OpenAI integration documentation](https://developers.openai.com/siwc/token-sharing-open-source)

## Browser version

1. Pair the notebook once using **Connection settings** and the [computer bridge](bridge/). For the ChatGPT subscription path, sign in to Codex CLI with ChatGPT on that computer and choose **Codex CLI** in Margin.
2. Write an idea or question on the canvas. Tap **Send**. The bridge sends the visible view and enabled board context to the selected model and returns the result to Margin.
3. Tap **Show answer** if you have panned away. You can edit or undo the reply.

Keep the bridge computer awake and reachable while using this version. Choosing **Anthropic API** explicitly uses separate API billing.

## Run locally

Use Node 22.13 or later. Run `npm ci`, `npm test`, and `npm run dev`. Use `npm run build` for the production frontend. Serve the built assets at the root of your chosen origin. For a hosted notebook, set `MARGIN_ORIGIN` on your bridge to the notebook's HTTPS origin.

## Chat-initiated connector experiment

The `connector/` folder contains the previous pilot. Its MCP tools serve a shared view to a chat and accept a reply from that chat. The notebook's Send action uses the direct computer connection.
