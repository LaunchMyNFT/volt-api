# Changelog

## 2026-12-08

- REST: `GET /v1/wallets/{address}/nfts`, the NFTs a wallet holds, optionally only those of the collections you list, with a count per collection and a `coverage` object that says which NFT standards the answer includes and which slot it describes. MPL Core assets only for now. New error code `index_unavailable` (503 while the holdings index is being rebuilt).
- MCP: tool `get_wallet_nfts` over the same data (server version 1.1.0).
- Agent Skill: when to use `get_wallet_nfts` and how to read its answers.
- `openapi.json` synced with the live document.

## 2026-12-07

- `openapi.json` synced with the live document: real example responses for every operation except the wallet ones (which would single out a real wallet), the wallets tag now says a wallet's buys and sells are under sales, and the search rate limit is per IP address.

## 2026-12-06

- REST API v1: collections (ranked list, search, summary, listings, traits, offers, sales, history), NFTs (detail, sales), sales across Volt, wallets (listings, offers, sales), status, OpenAPI 3.1 document.
- MCP server at `https://api.volt3.io/mcp`: read-only tools over the same data (protocol versions 2026-07-28 and 2025-11-25, 2025-06-18, 2025-03-26).
- Agent Skill `volt-nft-market-data` (`skills/`) for any agent that reads the open Agent Skills format, and a plugin listing so Claude Code can install the MCP server and the skill in one step.
- `openapi.json` synced with the live document: the volume and sales window descriptions now say what 0 means, that `all` covers every sale Volt has recorded for the collection, and that 30d and 90d can lag by up to 30 minutes.
