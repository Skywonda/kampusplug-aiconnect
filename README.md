# KampusPlug assistant on AI Connect

A shopping assistant for [KampusPlug](https://www.kampusplug.com), the student marketplace on Nigerian campuses that I co-founded. A visitor asks something like "any rechargeable fan at OAUSTECH?". The chat searches the live catalogue, reads prices, add-ons, delivery fees and pickup points, and links each product it names.

Try it at https://kampusplug-aiconnect.beepx.app. It runs on free compute, so the first visit after a quiet spell takes a few seconds to wake it.

The chat runs on the visitor's own AI account through [TensorPass AI Connect](https://github.com/tensorpass/aiconnect), so the site pays nothing per answer. The model reaches KampusPlug only through four read-only tools on an MCP server, which reads KampusPlug's public API.

## Tools

| Tool | What it answers |
| --- | --- |
| `list_filters` | The campuses (with the code the search takes) and the categories that hold products |
| `search_products` | Products by words, campus, category and order, 12 by default and 25 at most |
| `get_product` | One product: seller description, add-ons, stock, pickup point, delivery areas and fees |
| `get_shop` | One shop: what it sells, campus, pickup point, delivery areas and its newest products |

Every tool is annotated `readOnlyHint: true`, so the chat runs it without an approval card.

## Files

| File | Role |
| --- | --- |
| `server.mjs` | Serves the page, the Streamable HTTP MCP server at `/api/mcp`, the MCP Server Card and the AI Catalog |
| `catalog.mjs` | The four tools: schemas, argument checks, the KampusPlug API client and what each result shows |
| `access.mjs` | Who may call `/api/mcp`: CORS, and a rate limit per visitor network |
| `chatPolicy.mjs` | The instructions and guard settings, shared by the page, the server and the pen test |
| `index.html` | The page and the `<aiconnect-chat>` element |
| `test/` | Unit tests, a fixture KampusPlug API and the calls the MCP check makes |

## What keeps it safe

- **Public fields only.** Each result is built field by field. Database ids, seller user ids, verification states and take-down reasons never leave the server. Phone numbers in seller text are masked, since KampusPlug keeps payment on the platform.
- **Only what KampusPlug lists.** A hidden product, a taken-down product or a shop not yet approved reads as not found.
- **Bounded inputs.** Every string has a maximum length, slugs must match `^[a-z0-9-]+$`, `limit` stops at 25, and no tool takes an address. An error never repeats the model's input back to it.
- **Checked results.** Each result passes `checkToolResult` with the policy's deny patterns before it returns.
- **Limits on the server.** 60 requests a minute per visitor address, with an IPv6 visitor counted by its /64 network, and a 16 KB body cap. On Beep the last `X-Forwarded-For` entry is Beep's own proxy, so there the limit is shared by every visitor, and a forged entry changes nothing. A browser on another origin gets 403 unless `ALLOWED_ORIGIN` names it.
- **Light on KampusPlug.** Identical API reads are shared for 60 seconds, so a burst of questions doesn't become a burst of queries.
- **Pinned script.** The AI Connect element loads from jsDelivr at an exact version with a Subresource Integrity hash, checked against the npm tarball.

## Run it

Node.js 22 or later:

```bash
npm install
npm start
```

Open http://localhost:7300 in Chrome, then connect your AI from the chat with AI Wallet, or sign in to OpenRouter.

| Variable | Default | Use |
| --- | --- | --- |
| `PORT` | `7300` | The port |
| `PUBLIC_URL` | `http://localhost:7300` | The address the Server Card gives for `/api/mcp` |
| `KAMPUSPLUG_API_URL` | `https://api.kampusplug.com` | The API the tools read |
| `ALLOWED_ORIGIN` | empty | Other sites whose pages may call the tools, comma separated, or `*` |
| `TRUSTED_IP_HEADER` | empty | The header your proxy sets with the visitor's address, such as `x-forwarded-for`. Its last entry counts, since the proxy adds that one itself |

## Checks

```bash
npm test
```

The MCP check and the pen test come from the AI Connect repository's Claude Code skills. They run against the fixture API, so no attack string reaches KampusPlug:

```bash
npm run fixtures &
KAMPUSPLUG_API_URL=http://localhost:7301 npm start &
node <aiconnect>/integrations/claude-code/skills/aiconnect-mcp-tools/scripts/mcp-check.mjs --url http://localhost:7300/api/mcp --calls test/calls.json
node <aiconnect>/integrations/claude-code/skills/aiconnect-hardening/scripts/pentest.mjs --unit --policy chatPolicy.mjs
node <aiconnect>/integrations/claude-code/skills/aiconnect-hardening/scripts/pentest.mjs --mcp http://localhost:7300/api/mcp --policy chatPolicy.mjs
```

Results on 25 December 2026, AI Connect 0.1.27:

- `npm test`: 8 of 8 pass on Node.js 22.21 and 26.15.
- MCP check: no design findings, 7 of 7 calls as expected. The same check against the live API gave 4 of 4.
- Pen test, guards: 106 of 106 checks pass.
- Pen test, MCP server: 69 of 69 checks pass, and a burst meets a 429 after 43 requests.
- `discoverMcpServer` finds `/api/mcp` from the page's `<link rel="mcp">` and from `/.well-known/ai-catalog.json`.

Not run yet: the pen test's `--model` mode, which needs a model API key.

## AI use

Written with help from Claude Opus 5.5.

## License

MIT
