# Changelog

## 2026-12-06

- REST API v1: collections (ranked list, search, summary, listings, traits, offers, sales, history), NFTs (detail, sales), sales across Volt, wallets (listings, offers, sales), status, OpenAPI 3.1 document.
- MCP server at `https://api.volt3.io/mcp`: read-only tools over the same data (protocol versions 2026-07-28 and 2025-11-25, 2025-06-18, 2025-03-26).
- Agent Skill `volt-nft-market-data` (`skills/`) for any agent that reads the open Agent Skills format, and a plugin listing so Claude Code can install the MCP server and the skill in one step.
