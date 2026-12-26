# Changelog

## 2026-12-26

- In 1.18.2, the TypeScript client's `all("/events")` returns all recorded gaps, the latest coverage and a continuation cursor. A known gap sets `complete` to false. The cursor is safe to resume at a page boundary and null if the row limit cuts a page short. Use `pages` for checkpoints.
- The client and MCP send small SOL prices in decimal form down to one lamport. A rank change during an inventory read can return 503. Retry the page.
- Wallet trades count same-second sales of one NFT as ambiguous, even in a single transaction. Webhook retries preserve the original body across restarts and collection renames.

- In 1.18.1, the skill and the MCP server's instructions tell agents how to buy an NFT, follow the market live and receive webhooks through the REST API and the website. The MCP tools stay read-only.
- The skill has rules for buying: only when the user asks, for an amount the user confirmed, and never with their private key.

## 2026-12-25

- In 1.18.0, buy NFTs through the API: `POST /v1/nfts/{mint}/buy` returns a transaction for your own wallet to sign, for at most the amount you name. It needs a key made with a wallet. How to use it is in the [guide](https://www.volt3.io/developers#buying). The TypeScript client has `buy`, and `details` on a `VoltError`. The MCP server stays read-only and has no new tool.
- New: webhooks. Volt sends market events to a URL of yours. Free, five per wallet. Add one on your wallet page on [Volt](https://www.volt3.io). How to receive them is in the [reference](https://www.volt3.io/developers#webhooks).
- In 1.17.0, follow the market live: `GET /v1/events/stream` sends listings, price changes, delistings and sales as server-sent events, and goes on where you left off after a disconnect. It needs an API key, and an instant key is enough. `GET /v1/events` and the MCP tool `list_events` return the same events in pages. They are recorded from 25 December 2026 on and kept for 30 days.
- New: `typescript/volt.ts`, a client in one file with paging, retries and a type for every read except the event stream.
- In 1.16.0, rank the busiest collections over 24 hours, 7, 30 or 90 days by volume, sales or distinct buyers: `GET /v1/collections/rankings` and the MCP tool `list_collection_rankings`. Each entry has `largest_sale_share` and `top_buyer_share`: a high value means that its figures rest on one sale or on one wallet. Some sales are not counted, and the endpoint's description lists which.
- In 1.15.0, see what a wallet bought and later sold: `GET /v1/wallets/{address}/trades` and the MCP tool `get_wallet_trades`. Each row has both sales, what the wallet paid and received where known, and the difference. Transfers are not tracked, and an unknown amount is null.
- Sales paid in USDC on Tensor and OpenSea are now counted, with their USDC price and their SOL value at the time of the sale. The main Phygitals collection has them since 27 August, all others since 25 November. Sales in other tokens there, and sales in any token on Magic Eden, are still not counted.
- Lower, correct prices for some Tensor pool listings: Tensor does not charge the creator royalty on NFTs that do not enforce it, so `all_in_lamports` and floors leave it out and `royalty_bps` is 0.
- `openapi.json` synced with the live document.

## 2026-12-24

- In 1.14.0, see a collection's LaunchMyNFT launches: `GET /v1/collections/{id}/launch` and the MCP tool `get_collection_launches`. Each verified launch has its limit and minted count.
- In 1.13.0, page through every NFT Volt knows in a collection, listed or not: `GET /v1/collections/{id}/nfts` and the MCP tool `get_collection_nfts`. Filter by listed, trait, SOL price or rarity rank. A page counts as 1 request per started 10 of its `limit`. `complete` and `incomplete_reasons` say when some may be missing.
- `/listings`: `max_price_sol` and `min_price_sol` include a listing at exactly that price, a long trait filter can be paged, and `complete` is false when a filter could not judge some listings.
- In 1.12.0, see what buying into a collection costs: `GET /v1/collections/{id}/liquidity` and the MCP tool `get_collection_liquidity`. It returns the all-in cost of the cheapest 1, 5 and 10 NFTs, the listings and funded offers within 5, 10 and 20% of the best price, and the spread. A number Volt is not sure of is null with a reason.
- In 1.11.0, look up several items in one request: `GET /v1/collections/batch` takes up to 50 ids and `GET /v1/nfts/batch` up to 100 mints. MCP: new tools `get_collections` (up to 50) and `get_nfts` (up to 20). Each item is what the single read returns, or its own error. A batch counts as 1 request per started 10 ids against the limits.
- Get a free API key without a wallet: `POST /v1/keys`. It works for 30 days on the REST API and the MCP server, with its own limit of 600 requests per minute. Revoke it with `DELETE /v1/keys`.
- In 1.10.0, `GET /v1/communities` and `list_communities` can also sort by `active_wallets` (number of active wallets) and `volume` (SOL traded). Rows and community reports include `volume_sol`. Collections made up mostly of compressed NFTs are not ranked.
- Holder and community reports cover more collections: those grouped by creator, and those whose compressed NFTs Volt has indexed in full. A collection without holder data returns HTTP 409 with `holders_not_covered` and the reason.
- `openapi.json` synced with the live document.

## 2026-12-22

- In 1.9.0, `list_communities`, `get_collection_community` and both REST endpoints default to `scope=other_mints`. Volt counts all observed NFT trades and only mints in other verified collections it tracks. Use `scope=other` for the 1.8.0 default or `scope=all` to include all observed mints.

- In 1.8.0, `list_communities`, `get_collection_community` and both REST endpoints default to `scope=other` and return the selected scope. Use `scope=all` for the previous totals, including the community’s own collection, untracked collections and events with no known collection.

- Added `GET /v1/communities` and `GET /v1/collections/{id}/community` with matching MCP tools `list_communities` and `get_collection_community`. Updated the OpenAPI snapshot, skill and manifests for 1.7.0.

- Added optional `holder_page` to the holder endpoint and MCP tool for up to 50 ranked wallets, ten per page. Updated the OpenAPI snapshot, skill and manifests for 1.6.0.

- Added `GET /v1/collections/{id}/holders` and `get_collection_holders` for daily NFT holder distribution, concentration, collection overlap and trading activity.
- Added the snapshot time and counting rules to the market data skill. Missing reports return HTTP 503 with `holders_unavailable`.
- Updated the OpenAPI snapshot, MCP server manifest and Claude Code plugin for 1.5.0.

## 2026-12-19

- REST: MPL Core assets have `frozen` and `delegate` in `GET /v1/wallets/{address}/nfts` rows and in `GET /v1/nfts/{mint}` `ownership`. `frozen` is true when a FreezeDelegate or PermanentFreezeDelegate plugin is frozen, on the asset or on its collection (an asset's own plugin replaces its collection's plugin of the same type). `delegate` is the asset's TransferDelegate authority; permanent delegates set by the creator are not reported. Both stay null while the index is still reading the plugins, or when it is not sure of them.
- MCP: `get_nft` and `get_wallet_nfts` return them for MPL Core too (server version 1.4.0).
- Agent Skill: frozen and delegate for MPL Core.
- `openapi.json` synced with the live document.

## 2026-12-18

- REST: `GET /v1/nfts/{mint}` has `ownership`, from Volt's NFT state index: standard, `state` (`live`, `burnt`, `zero_supply`, `unknown`), owner, the Token Metadata `token_account`, `frozen`, `delegate`, the verified collection, a programmable NFT's `token_record`, `refreshing` and `published_through`; `ownership_known` is false while the index cannot answer.
- REST: `GET /v1/nfts/{mint}` also answers for NFTs Volt knows only from that index, with ownership and no market data (`collection` can then be null).
- REST: `GET /v1/wallets/{address}/nfts` rows have `frozen` and `delegate`; Token Metadata rows also `token_account`. Null when not known, and for MPL Core assets for now.
- MCP: `get_nft` and `get_wallet_nfts` return the same fields (server version 1.3.0).
- Agent Skill: ownership, frozen and delegate.
- `openapi.json` synced with the live document.

## 2026-12-17

- REST: listing rows and `GET /v1/nfts/{mint}` have `traits`, every trait as `{trait_type, value}`, sorted by type. Some collections give an NFT several values of one type; `attributes` keeps one value per type, `traits` all of them.
- REST: `floor_all_in` matches checkout for collections whose NFTs carry a 0% royalty under a collection that sets one.
- MCP: `get_nft` returns `traits`; `get_listings` rows carry `traits` only when a type has several values (server version 1.2.0).
- Agent Skill: the trait filter, `traits`, Token Metadata wallet coverage and `traits_unavailable`.
- `openapi.json` synced with the live document.

## 2026-12-16

- REST: `GET /v1/collections/{id}/listings` takes `trait` (repeatable, "Type:Value" with the names `/traits` returns): the same type matches any of its values, different types must all match. New error code `traits_unavailable` (409 when the collection has no trait index to filter by).
- MCP: `get_listings` takes `trait`.

## 2026-12-13

- REST: `GET /v1/wallets/{address}/nfts` can include classic Token Metadata NFTs, programmable ones with their `token_record` (lock state and delegate), once that index is published; `coverage.standards` says which standards an answer covers. New `incomplete_sources` value `missing_token_record`.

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
