// Client for Volt's Solana NFT API, version 1.18.2. Copy this file into your project.
// Docs: https://www.volt3.io/developers#typescript  Source: https://github.com/LaunchMyNFT/volt-api (MIT)
// No dependencies. Needs fetch and AbortSignal.any: Node 20.3, current browsers, Cloudflare Workers.
// Generated from the OpenAPI document: do not edit, take the current file instead.

export interface VoltOptions {
  /** Optional API key. Never put one in a web page: everyone who opens the page can read it and use up its limit. */
  key?: string | undefined;
  baseUrl?: string;
  /** Time limit of each try, in milliseconds. Default 15,000. */
  timeoutMs?: number;
  /** How often a read refused with 429 or 503 and a Retry-After is tried again. Default 2; 0 turns it off. */
  retries?: number;
  /** A longer Retry-After than this is an error at once. In seconds, default 60. */
  maxRetryAfter?: number;
}
export interface VoltCall {
  /** Ends the call, a wait between tries included. */
  signal?: AbortSignal | undefined;
}

type Path = keyof Reads;
type Args<P extends Path> = Reads[P]["args"];
type Answer<P extends Path> = Reads[P]["answer"];
/** The reads with a `cursor`. */
export type PagedPath = { [P in Path]: "cursor" extends keyof Args<P> ? Answer<P> extends { data: unknown[]; next_cursor: string | null } ? P : never : never }[Path];
/** null: the list does not say. */
type Complete<P extends Path> = Answer<P> extends { complete: boolean } ? boolean : boolean | null;
type Row<P extends Path> = Answer<P> extends { data: Array<infer R> } ? R : never;
type EventDetails = Pick<EventList, "gaps" | "coverage"> & { next_cursor: string | null };
type Collected<P extends PagedPath> = { rows: Row<P>[]; complete: Complete<P> } & (P extends "/events" ? EventDetails : unknown);
// `{}` alone would take anything: a read without parameters gets the empty record instead.
type Rest<P extends Path, Call> = [keyof Args<P>] extends [never] ? [args?: Record<string, never>, call?: Call]
  : {} extends Args<P> ? [args?: Args<P>, call?: Call] : [args: Args<P>, call?: Call];

/** `timeout`: no answer in time. `no_answer`: none at all, or none the API itself gave. New codes may be added. */
export type VoltErrorCode = ApiError["error"]["code"] | "timeout" | "no_answer" | (string & {});
/** What a refused `buy` says besides: the cost now, the lowest maximum that works, the SOL needed, the reason. */
export type VoltErrorDetails = Partial<Omit<PurchaseError["error"], "code" | "message" | "docs_url">>;

export class VoltError extends Error {
  override readonly name = "VoltError";
  /** The HTTP status, 0 without an answer. */
  readonly status: number;
  readonly code: VoltErrorCode;
  /** Seconds to wait before trying again, when the API said so. */
  readonly retryAfter: number | null;
  readonly details: VoltErrorDetails;
  constructor(status: number, code: VoltErrorCode, message: string, retryAfter: number | null = null, cause?: unknown, details: VoltErrorDetails = {}) {
    super(message);
    Object.defineProperty(this, "cause", { value: cause }); // its option needs ES2022
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.details = details;
  }
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => { clearTimeout(timer); reject(signal!.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

// Accept both ways of converting whole lamports to SOL, without rounding a fractional filter.
function queryValue(key: string, value: unknown) {
  if (typeof value !== "number" || !key.endsWith("_price_sol")) return String(value);
  const lamports = Math.round(value * 1e9);
  const sol = lamports / 1e9;
  if (value !== sol && value !== lamports * 1e-9) return String(value);
  return sol > 0 && sol < 1e-6 ? sol.toFixed(9) : String(sol);
}

/** Volt's API. No request is made until you ask for something. */
export function volt({ key, baseUrl = "https://api.volt3.io/v1", timeoutMs = 15_000, retries = 2, maxRetryAfter = 60 }: VoltOptions = {}) {
  async function once<T>(url: string, init: RequestInit, signal?: AbortSignal, limitMs = timeoutMs): Promise<T> {
    signal?.throwIfAborted();
    const limit = AbortSignal.timeout(limitMs);
    let status = 0;
    try {
      // A redirect, if followed, takes the key along. Workers refuse "error".
      const response = await fetch(url, { ...init, redirect: "manual", signal: signal ? AbortSignal.any([signal, limit]) : limit });
      status = response.status;
      if (response.ok) return await response.json() as T;
      const wait = response.headers.get("retry-after");
      const text = await response.text();
      let error: Partial<ApiError["error"]> | undefined;
      try { error = (JSON.parse(text) as ApiError | null)?.error; } catch { /* not from the API itself */ }
      if (typeof error !== "object") error = undefined; // a proxy's own JSON
      const { code, message, docs_url, ...details } = error ?? {};
      throw new VoltError(status, code ?? "no_answer", message ?? `HTTP ${status}`, wait && /^\d+$/.test(wait) ? Number(wait) : null, undefined, details);
    } catch (error) {
      if (error instanceof VoltError) throw error;
      signal?.throwIfAborted();
      throw limit.aborted
        ? new VoltError(status, "timeout", `No answer within ${limitMs} ms`, null, error)
        : new VoltError(status, "no_answer", "No usable answer", null, error);
    }
  }

  async function read<P extends Path>(path: P, args: object, { signal }: VoltCall = {}): Promise<Answer<P>> {
    const rest = new Map<string, unknown>(Object.entries(args));
    const filled = path.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = rest.get(name);
      // "." and ".." would ask for another path.
      if (value == null || /^\.{0,2}$/.test(String(value))) throw new TypeError(`${path} needs ${name}`);
      rest.delete(name);
      return encodeURIComponent(String(value));
    });
    const query = new URLSearchParams();
    for (const [name, value] of rest) {
      if (value !== undefined) for (const one of Array.isArray(value) ? value : [value]) query.append(name, queryValue(name, one));
    }
    const url = `${baseUrl}${filled === "/" ? "" : filled}${query.size ? `?${query}` : ""}`;
    for (let attempt = 0; ; attempt++) {
      try {
        return await once<Answer<P>>(url, key ? { headers: { "x-api-key": key } } : {}, signal);
      } catch (error) {
        const wait = error instanceof VoltError && (error.status === 429 || error.status === 503) ? error.retryAfter : null;
        if (wait === null || wait > maxRetryAfter || attempt >= retries) throw error;
        await sleep(wait * 1000 + Math.random() * 500, signal);
      }
    }
  }

  /** One request, e.g. `get("/collections/{id}", { id })`. An error in a row of a batch is data and is not thrown. */
  function get<P extends Path>(path: P, ...[args = {}, call]: Rest<P, VoltCall>): Promise<Answer<P>> {
    return read(path, args, call);
  }

  /**
   * Every page of a read with a `cursor`, whole. Some lists have figures on their first page only. `/events` ends where
   * nothing newer is recorded yet: keep the last page's `next_cursor` and go on from it later.
   */
  async function* pages<P extends PagedPath>(path: P, ...[args = {}, call]: Rest<P, VoltCall>): AsyncGenerator<Answer<P>, void> {
    let cursor = (args as { cursor?: string }).cursor;
    do {
      const page = await read(path, { ...args, cursor }, call);
      yield page;
      cursor = (page as { has_more?: boolean }).has_more === false ? undefined : page.next_cursor ?? undefined;
    } while (cursor);
  }

  /**
   * The rows of every page. `complete` is false when a page said so, or when there are more than `max` rows
   * (default 10,000): then rows can be missing, so an absence proves nothing. It is null when the list does not say.
   * For `/events`, a recorded gap sets `complete` to false. Returns all gaps, the latest coverage and a
   * continuation cursor. Only a cut inside a page discards its cursor. Use pages to checkpoint long reads.
   */
  async function all<P extends PagedPath>(path: P, ...[args, call]: Rest<P, VoltCall & { max?: number }>): Promise<Collected<P>> {
    const { max = 10_000, ...rest } = call ?? {};
    const rows: Row<P>[] = [];
    let complete: boolean | null = true;
    const events: EventDetails | null = path === "/events" ? { gaps: [], coverage: [], next_cursor: null } : null;
    for await (const page of pages(path, ...([args, rest] as unknown as Rest<P, VoltCall>))) {
      for (const row of page.data) rows.push(row as Row<P>);
      if (events) {
        const log = page as EventList;
        events.gaps.push(...log.gaps);
        events.coverage = log.coverage;
        events.next_cursor = log.next_cursor;
        complete = events.gaps.length ? false : null;
        if (rows.length === max && log.has_more) return { rows, complete: false, ...events } as Collected<P>;
      } else {
        complete &&= (page as { complete?: boolean }).complete ?? null;
      }
      if (rows.length > max) {
        if (events) events.next_cursor = null; // the page cursor would skip rows we did not return
        return { rows: rows.slice(0, max), complete: false, ...events } as Collected<P>;
      }
    }
    return { rows, complete, ...events } as Collected<P>;
  }

  /**
   * Makes a free key that works for 30 days. It is shown only once: store it and reuse it, because an address gets
   * 50 in 24 hours. This client goes on without it: pass it as `key` to a new one. Never tried again by itself.
   */
  function createKey({ signal }: VoltCall = {}): Promise<InstantKey> {
    return once<InstantKey>(`${baseUrl}/keys`, { method: "POST" }, signal);
  }

  /**
   * The unsigned transaction that buys this NFT for at most `max_total_lamports`. Sign and send it yourself, at once: it is
   * valid for about 30 seconds. Needs a `key` made with a wallet, and a server: browsers cannot call it. Has 60 seconds
   * to answer, or `timeoutMs` if that is more. Never tried again by itself.
   */
  function buy(mint: string, order: PurchaseRequest, { signal }: VoltCall = {}): Promise<Purchase> {
    const headers = { "content-type": "application/json", ...(key ? { "x-api-key": key } : {}) };
    return once<Purchase>(`${baseUrl}/nfts/${encodeURIComponent(mint)}/buy`, { method: "POST", headers, body: JSON.stringify(order) }, signal, Math.max(timeoutMs, 60_000));
  }

  return { get, pages, all, createKey, buy };
}

/** Every read: what it takes and what it answers. */
export interface Reads {
  /** API index. Entry point listing the API's documents and endpoints. Start here if you know nothing else about the API. */
  "/": {
    args: {};
    answer: Index;
  };
  /** Index freshness. How current Volt's index is: the last indexed Solana slot, how far it trails the chain, and the age of the indexer's heartbeat. Check this when data looks stale. */
  "/status": {
    args: {};
    answer: Status;
  };
  /** Top collections by trading volume. Solana NFT collections ranked by SOL volume over a time window, with floor price, best offer, listed count and volumes. Use it for questions about top or trending collections. Up to 500 collections, paged with next_cursor. Rankings move while you page (each page reflects the ranking at that moment), so de-duplicate by id. */
  "/collections": {
    args: {
      /** Ranking window. */
      window?: "1h" | "3h" | "6h" | "24h";
      /** Include real-world-asset collections (e.g. tokenised cards), excluded by default. */
      include_rwa?: boolean;
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (only valid with the same window and include_rwa). */
      cursor?: string;
    };
    answer: CollectionList;
  };
  /** Busiest collections over 24 hours, 7, 30 or 90 days. Solana NFT collections ranked by volume, number of sales or number of distinct buyers. Volume is market turnover, not holder activity (for that see /communities). Some sales are not counted, so a figure can be lower than the real volume: those paid in a token on Magic Eden, or in one other than USDC on Tensor or OpenSea (in any token before 25 November 2026, except in the main Phygitals collection), most of Token-2022 NFTs, and some of compressed or Open Creator Protocol NFTs on Magic Eden. A high top_buyer_share means that the figures rest on one wallet, and a high largest_sale_share that they rest on one sale. The figures are calculated about every 30 minutes, and as_of says when, so the 24h ranking can differ a little from /collections, which is live. All pages of one listing show the same calculation. A marketplace that Volt has not recorded for the whole window is left out and named in marketplaces_not_counted. */
  "/collections/rankings": {
    args: {
      /** Trailing window that ends at as_of. */
      window?: "24h" | "7d" | "30d" | "90d";
      /** What to rank by, highest first. Ties go by volume, then sales, then buyers, then a fixed order. */
      sort?: "volume" | "sales" | "buyers";
      /** Include real-world-asset collections (e.g. tokenised cards), excluded by default. */
      include_rwa?: boolean;
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (only valid with the same window, sort and include_rwa, for two hours after as_of). */
      cursor?: string;
    };
    answer: CollectionRankingList;
  };
  /** One collection's floor, offers, volumes and state. Everything Volt knows about one collection right now: floor price, best offer, listed count, volumes and sales per window, supply, and how complete Volt's data for it is. The id is a Volt id (from search or a list) or the collection's on-chain address. A collection Volt has stopped tracking live answers book_state "cold" with nulls instead of numbers. */
  "/collections/{id}": {
    args: {
      /** Volt collection id (e.g. mad-lads-j1s9) or on-chain collection address. */
      id: string;
    };
    answer: CollectionDetail;
  };
  /** A collection's active listings. NFTs for sale in a collection across marketplaces (Magic Eden, Tensor, Orbis, OpenSea), cheapest first by default, with the listed price, the all-in price a buyer pays, fees, seller, rarity rank and traits. Ordered by listed (quoted) price; all_in_* is what checkout costs. Listings proven unfillable are left out. Paged with next_cursor; a filter that matches few listings can return short pages that still carry a next_cursor. */
  "/collections/{id}/listings": {
    args: {
      /** Volt collection id or on-chain collection address. */
      id: string;
      /** Order by listed price. */
      sort?: "price_asc" | "price_desc";
      /** Only these marketplaces (repeat the parameter for several). */
      marketplace?: Array<"magic_eden" | "tensor" | "orbis" | "opensea">;
      /** Only NFTs with these traits, each as Type:Value with the exact names /traits lists (split at the first colon, so a value may contain one). Repeat it: values of the same type match any (OR), different types must all match (AND), e.g. trait=Background:Red&trait=Background:Blue&trait=Gender:Female. At most 8 types and 64 trait parameters; a type and a value are each at most 256 characters. An unknown type or value matches nothing. 409 traits_unavailable when Volt has no readable trait index for the collection (/traits gives the reason); 503 traits_refreshing while it is restored or rebuilt (retry after Retry-After seconds). */
      trait?: Array<string>;
      /** Lowest listed price in SOL (inclusive). Stablecoin-priced listings are compared at the current SOL rate, and left out when no fresh rate is available. */
      min_price_sol?: number;
      /** Highest listed price in SOL (inclusive). */
      max_price_sol?: number;
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (only valid with the same parameters). */
      cursor?: string;
    };
    answer: ListingList;
  };
  /** Every NFT of a collection, listed or not. Page through every NFT Volt knows in a collection, for sale or not. Each row is what /nfts/{mint} answers. Follow next_cursor until it is null: every NFT comes once, and a page can be short or empty before the end. NFTs known to be burned are left out. An NFT whose metadata Volt has not read yet appears only while it is listed, with metadata_pending true, and no trait or rank filter matches it. When complete is false, a missing NFT means unknown, not that it does not exist. For the cheapest listings use /collections/{id}/listings. Counts as 1 request per started 10 of limit. */
  "/collections/{id}/nfts": {
    args: {
      /** Volt collection id or on-chain collection address. */
      id: string;
      /** mint: a fixed order by mint address (not plain alphabetical). rarity: rarest first, by rarity_rank; NFTs without a rank are left out, and a cursor stops working with 400 when Volt computes the ranks again (start again without one). 409 ranks_unavailable when the collection has no ranks. */
      sort?: "mint" | "rarity";
      /** true: only NFTs with a buyable listing. false: only NFTs without one. Omit it for both. */
      listed?: boolean;
      /** Only NFTs with these traits, each as Type:Value with the exact names /traits lists (split at the first colon, so a value may contain one). Repeat it: values of the same type match any (OR), different types must all match (AND), e.g. trait=Background:Red&trait=Background:Blue&trait=Gender:Female. At most 8 types and 64 trait parameters; a type and a value are each at most 256 characters. An unknown type or value matches nothing. 409 traits_unavailable when Volt has no readable trait index for the collection (/traits gives the reason); 503 traits_refreshing while it is restored or rebuilt (retry after Retry-After seconds). */
      trait?: Array<string>;
      /** Lowest listed price in SOL (inclusive). A price filter selects listed NFTs only. Stablecoin-priced listings are compared at the current SOL rate. */
      min_price_sol?: number;
      /** Highest listed price in SOL (inclusive). */
      max_price_sol?: number;
      /** Lowest rarity_rank (inclusive; 1 is the rarest). NFTs without a rank never match. 409 ranks_unavailable when the collection has no ranks. */
      min_rank?: number;
      /** Highest rarity_rank (inclusive). */
      max_rank?: number;
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (only valid with the same parameters; limit may change). */
      cursor?: string;
    };
    answer: CollectionNftList;
  };
  /** A collection's offers (bids). Open offers to buy any NFT of the collection (collection_bids) or NFTs with given traits (trait_bids), best for the seller first: price, what a seller receives after fees and royalties (net), quantity, marketplace and whether Volt holds current on-chain evidence that the offer can pay (funding_verified, never checked live). Offers known to be dead are left out. When complete is false, some marketplace's offers are not loaded or only partly (incomplete_sources), so a missing offer means unknown, not none. */
  "/collections/{id}/bids": {
    args: {
      /** Volt collection id or on-chain collection address. */
      id: string;
    };
    answer: BidList;
  };
  /** What buying costs now, and how deep the offers are. The all-in cost of buying the cheapest 1, 5 and 10 NFTs, and how many listings and funded offers are close to the best price. Offer amounts are gross: what the buyer pays, not what a seller receives. The answer counts only what can be relied on, and left_out says how much that removed: a pool may change its price after each sale, so only its first sale counts unless its price is known to stay the same; an account behind several offers is counted once; offers without evidence of funding and trait offers are not counted. A number Volt cannot support is null with a reason. NFTs already sold, offers on other collections from the same account and price changes can still make a purchase or sale differ. Offers come from Magic Eden, Tensor and OpenSea. Orbis has none. */
  "/collections/{id}/liquidity": {
    args: {
      /** Volt collection id or on-chain collection address. */
      id: string;
    };
    answer: Liquidity;
  };
  /** Rank NFT communities by holder activity. Daily rankings of tracked collections with at least 100 holder wallets. Collections made up mostly of compressed NFTs are not ranked. Sort by the number of active wallets, by SOL volume or by a category’s share of wallets, then by wallet count descending and raw collection address ascending. Compare as_of across pages. A minters ranking returns 503 if mint history does not cover the window. Counts refer to distinct current holder wallets. volume_sol is what they traded in SOL. The default (other_mints) counts every observed NFT purchase and sale, including trades in this collection and trades with no known collection. Mints count only in other verified collections tracked by Volt. Use other to count trades only in other collections tracked by Volt, or all to include every observed mint as well. Eligible holders own confirmed NFTs. Compressed NFTs count only in collections whose compressed NFTs Volt has indexed in full. Off-curve and system owners are excluded. Supported compressed mints can still count as activity. Volt counts signed recipients of supported Core, Token Metadata and Bubblegum mints across Solana launchpads. Counts can miss custodial mints, print editions and multi-transaction flows even with a full window. A wallet can buy, sell and mint in the same window and counts once toward active. When a window lacks complete mint history, minters is null and active, collectors and dormant use trades alone. A missing or expired snapshot returns 503 community_unavailable. */
  "/communities": {
    args: {
      /** The default (other_mints) counts every observed NFT purchase and sale, including trades in this collection and trades with no known collection. Mints count only in other verified collections tracked by Volt. Use other to count trades only in other collections tracked by Volt, or all to include every observed mint as well. */
      scope?: "other_mints" | "other" | "all";
      /** Trailing activity window ending at as_of. */
      window?: "7d" | "30d" | "90d";
      /** active_wallets ranks by the number of active wallets and volume by volume_sol. Every other option ranks by the share of current holders in that category. Highest first. */
      sort?: "active" | "buyers" | "sellers" | "minters" | "collectors" | "dormant" | "active_wallets" | "volume";
      /** Page of 25 communities. Follow next_page until null. */
      page?: number;
    };
    answer: CommunityBoard;
  };
  /** NFT activity of a collection’s current holders. Daily activity over the trailing 7, 30 and 90 days, including the top collections bought and minted by these wallets. Available for tracked collections with eligible holders, including those below the rankings threshold. Counts refer to distinct current holder wallets. volume_sol is what they traded in SOL. The default (other_mints) counts every observed NFT purchase and sale, including trades in this collection and trades with no known collection. Mints count only in other verified collections tracked by Volt. Use other to count trades only in other collections tracked by Volt, or all to include every observed mint as well. Eligible holders own confirmed NFTs. Compressed NFTs count only in collections whose compressed NFTs Volt has indexed in full. Off-curve and system owners are excluded. Supported compressed mints can still count as activity. Volt counts signed recipients of supported Core, Token Metadata and Bubblegum mints across Solana launchpads. Counts can miss custodial mints, print editions and multi-transaction flows even with a full window. A wallet can buy, sell and mint in the same window and counts once toward active. When a window lacks complete mint history, minters is null and active, collectors and dormant use trades alone. A missing or expired snapshot returns 503 community_unavailable. */
  "/collections/{id}/community": {
    args: {
      /** Volt collection id or on-chain collection address. */
      id: string;
      /** The default (other_mints) counts every observed NFT purchase and sale, including trades in this collection and trades with no known collection. Mints count only in other verified collections tracked by Volt. Use other to count trades only in other collections tracked by Volt, or all to include every observed mint as well. */
      scope?: "other_mints" | "other" | "all";
    };
    answer: CommunityActivity;
  };
  /** Top holders, distribution, concentration, NFT trading activity and overlap. Use holder_page for ten ranked wallets at a time, up to 50. Follow top_holders.next_page until null and compare as_of between pages. Daily snapshot of distinct on-curve owners of confirmed Core, Token Metadata and compressed NFTs. Compressed NFTs count only in collections whose compressed NFTs Volt has indexed in full. NFTs with no on-chain collection are grouped by their first verified creator. Excludes pending ownership, off-curve accounts and the system address. An address may represent a custodian. Sales cover all collections in Volt’s archive. Counts refer to the current holders at as_of. Use wallets for the denominator of overlap and activity, nfts for the top ten share. These counts differ from supply and original mints. A missing or expired snapshot returns 503 holders_unavailable. 409 holders_not_covered means Volt has no holder data for the collection, and the message says why. */
  "/collections/{id}/holders": {
    args: {
      /** Volt collection id or on-chain collection address. */
      id: string;
      /** Top holder page, ten addresses per page. An empty page means no more ranked wallets. */
      holder_page?: number;
    };
    answer: HolderInsights;
  };
  /** A collection's LaunchMyNFT launches: limit and minted count of each. Every verified launch of the collection on LaunchMyNFT, oldest first. Several are normal: a creator can extend a collection with another launch, which has its own page, limit and count. LaunchMyNFT does not record which launches are extensions, so this answer does not say. NFTs can also be added outside any launch, or burned, so the counts need not add up to the current supply in /collections/{id}. A launch is listed when its on-chain mint machine, the public LaunchMyNFT record of that machine's owner and the collection itself agree. Not covered: hidden launches, LaunchMyNFT's oldest candy machines, and launches whose account closed before Volt first read it. A new launch usually appears within two hours. */
  "/collections/{id}/launch": {
    args: {
      /** Volt collection id or on-chain collection address. */
      id: string;
    };
    answer: CollectionLaunches;
  };
  /** A collection's volume, sales, floor and listed count over time. Oldest first, up to 14 days: 10-minute points for the current UTC hour and the 23 before it, hourly points before that (interval_minutes says which). The newest point covers an interval still in progress. Volume and sales per hour are the larger of Volt's live and archived figures, so they can differ slightly from /sales; within the 10-minute window an archived-only sale is counted in its hour's first 10-minute point. floor is the all-in buy-now floor: for hourly points the floor first recorded in that hour, for 10-minute points the lowest in the interval (an on-the-hour point without its own record falls back to the hour's first recorded floor). listed is the number of listings. Collections Volt no longer tracks live keep their archived hourly history (floor and listed may then be null). */
  "/collections/{id}/history": {
    args: {
      /** Volt collection id or on-chain collection address. */
      id: string;
      /** How far back, in hours: the window starts at the UTC hour boundary that many hours before the current hour ends. */
      hours?: number;
    };
    answer: History;
  };
  /** A collection's sales. Completed NFT sales from Volt's on-chain archive, newest first, including collections no longer tracked live. Each sale includes the current NFT name and the buyer’s SOL payment when known. Trading volume uses the recorded sale price. */
  "/collections/{id}/sales": {
    args: {
      /** Volt collection id or on-chain collection address. */
      id: string;
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (same parameters only). */
      cursor?: string;
    };
    answer: SaleList;
  };
  /** A collection's traits with counts and floors. Every trait type and value in a collection with how many NFTs have it, how many are listed, and a floor price for it (SOL-priced listings). When Volt's trait index for the collection is not readable, traits_available is false with a reason instead of an empty list; 503 traits_refreshing only while a rebuild is queued or running (retry after Retry-After seconds). */
  "/collections/{id}/traits": {
    args: {
      /** Volt collection id or on-chain collection address. */
      id: string;
    };
    answer: TraitList;
  };
  /** Find collections by name or address. Collections whose name or Volt id contains the query (case-insensitive), or whose on-chain collection address equals it. Names and ids match anywhere; internal ids (with a colon) only exactly. Exact and prefix matches come first, then by 24h volume. Use it to turn a collection name into its id. Limited to about 60 searches per minute per IP address. */
  "/collections/search": {
    args: {
      /** Name fragment (2-100 characters) or an on-chain collection address. */
      q: string;
      /** Maximum results. */
      limit?: number;
    };
    answer: CollectionList;
  };
  /** Up to 50 collections in one request. Several collections by Volt id or on-chain address, each exactly as /collections/{id} answers it. Items come in the order asked for, duplicates included. Check each item for an error even when complete is true. For example, an unknown id returns not_found alongside the other results. If complete is false, retry only items with temporarily_unavailable or internal_error. Counts against the rate limit as 1 request per 10 ids or part of 10, duplicates included. */
  "/collections/batch": {
    args: {
      /** 1 to 50 Volt collection ids or on-chain collection addresses, comma-separated. */
      ids: string;
    };
    answer: CollectionBatch;
  };
  /** Recent sales across Volt. Every completed NFT sale Volt indexed, newest first. Real-world-asset collections (tokenised cards and similar, very high volume) are left out unless include_rwa=true. */
  "/sales": {
    args: {
      /** Include real-world-asset collections. */
      include_rwa?: boolean;
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (same parameters only). */
      cursor?: string;
    };
    answer: SaleList;
  };
  /** One NFT. One NFT by its mint, without knowing its collection: name, image, attributes, rarity rank, its current listing (priced all-in, as /collections/{id}/listings shows it; null when it is not listed or not buyable now), its last sale, and its ownership from Volt's on-disk index of NFT state (holder, token account, frozen, delegate, burnt). metadata_pending is true while Volt has no metadata for it yet. 404 when Volt does not know the mint as a market NFT and its NFT state index has no NFT at it, or cannot answer right now. */
  "/nfts/{mint}": {
    args: {
      /** The NFT's mint (asset id). */
      mint: string;
    };
    answer: Nft;
  };
  /** Up to 100 NFTs in one request. Several NFTs by mint, from any collections, each exactly as /nfts/{mint} answers it. Items come in the order asked for, duplicates included. Check each item for an error even when complete is true. For example, an unknown id returns not_found alongside the other results. If complete is false, retry only items with temporarily_unavailable or internal_error. Counts against the rate limit as 1 request per 10 ids or part of 10, duplicates included. */
  "/nfts/batch": {
    args: {
      /** 1 to 100 NFT mints (asset ids), comma-separated. */
      mints: string;
    };
    answer: NftBatch;
  };
  /** One NFT's sales. Completed sales of a single NFT, newest first. */
  "/nfts/{mint}/sales": {
    args: {
      /** The NFT's mint (asset id). */
      mint: string;
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (same parameters only). */
      cursor?: string;
    };
    answer: SaleList;
  };
  /** A wallet's buys and sells. Completed sales where the wallet was the buyer or the seller, newest first. */
  "/wallets/{address}/sales": {
    args: {
      /** A Solana wallet address. */
      address: string;
      /** Only sales where the wallet was the buyer, or the seller. */
      role?: "buyer" | "seller";
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (same parameters only). */
      cursor?: string;
    };
    answer: SaleList;
  };
  /** A wallet's completed trades. NFTs this wallet bought in one recorded sale and sold in a later one: one row per purchase and the resale that followed it, newest resale first. Each purchase is used once, and buying the NFT again starts a new trade. Volt's sales archive does not track transfers. The NFT may have left this wallet and come back between the two sales. Settlement amounts leave out network fees, account rent, rewards and any other activity of the wallet. Only a sale directly after a purchase of the same NFT counts. Several sales of an NFT in the same second have no known order and are left out, even inside one transaction. The stored instruction index alone cannot establish execution order. Coverage says how many of the wallet's NFTs are not in a trade, and why. The counts stay the same on every page. */
  "/wallets/{address}/trades": {
    args: {
      /** A Solana wallet address. */
      address: string;
      /** Only trades resold in this period, ending now. The purchase can be older. all covers the whole sales archive. */
      window?: "7d" | "30d" | "90d" | "all";
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (same parameters only). */
      cursor?: string;
    };
    answer: WalletTradeList;
  };
  /** A wallet's active listings. Direct listings (Magic Eden, Tensor, Orbis, OpenSea) this wallet has on NFTs in collections Volt tracks, from Volt's owner index, ordered by collection and mint. Pool listings are not included. index_state building means Volt's wallet index has not finished its first build (one flag for all wallets) and complete is false. A listing the index missed (rare) shows here once it is next updated. */
  "/wallets/{address}/listings": {
    args: {
      /** A Solana wallet address. */
      address: string;
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (same parameters only). */
      cursor?: string;
    };
    answer: WalletListingList;
  };
  /** A wallet's open offers. Offers this wallet has open in collections Volt tracks: Tensor standing offers and Magic Eden pools Volt has seen on-chain, from Volt's owner index, with the same funding evidence as /collections/{id}/bids. OpenSea offers and Magic Eden pools Volt has not seen on-chain are not included (OpenSea offers do appear in /collections/{id}/bids). */
  "/wallets/{address}/offers": {
    args: {
      /** A Solana wallet address. */
      address: string;
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (same parameters only). */
      cursor?: string;
    };
    answer: WalletOfferList;
  };
  /** The NFTs a wallet holds. MPL Core, classic SPL Token Metadata and scoped compressed holdings in collection order, regular before compressed within each collection, then mint (raw bytes). Collections and creators are alternatives. For compressed absence require a first-page zero and a known, non-partial compressed_filters set. A zero applies only to that set at standards.compressed.through. Each page is a separate snapshot. Gates use coverage.gate and its first-page counts by standard. Use a separate Token Metadata check unless its gate verdict is complete. Verify on-chain before granting access. */
  "/wallets/{address}/nfts": {
    args: {
      /** A Solana wallet address. A program-owned vault shows what it holds, as itself. */
      address: string;
      /** Only NFTs of these collections: 1 to 50 on-chain collection addresses (MPL Core collection accounts or verified Token Metadata or compressed collection mints), comma-separated, each once. A Volt collection id is not accepted here; a tracked collection's address is in addresses of /collections/{id}. */
      collections?: string;
      /** 1 to 50 unique verified creator addresses, comma-separated. Matches verified creators of compressed and indexed Token Metadata NFTs. */
      creators?: string;
      /** 1 to 50 unique gate addresses, comma-separated. Requires match and excludes collections and creators. */
      ids?: string;
      /** LaunchMyNFT gate mode. Both accept undelegated compressed NFTs by verified creator. Both accept Token Metadata verified creators. Only gate also accepts Core collections and verified Token Metadata collections with a creator list. */
      match?: "gate" | "gate_minter";
      /** Page size. */
      limit?: number;
      /** next_cursor from the previous page (same address and filters only). */
      cursor?: string;
    };
    answer: WalletNftList;
  };
  /** This OpenAPI document. The machine-readable description of every endpoint (OpenAPI 3.1). */
  "/openapi.json": {
    args: {};
    answer: Record<string, unknown>;
  };
  /** Market events, oldest first. New listings, price changes, delistings and sales on Solana's NFT marketplaces, in the order Volt recorded them. Use it to catch up or to poll. For live events use the stream, for older sales /sales. - Without a cursor it starts at the oldest event kept. Events are kept for 30 days and recorded since 25 December 2026. - `next_cursor` is always set, also at the end, where it returns what is new since. It works with any filter, and as the stream's Last-Event-ID. - Go on while `has_more` is true, also after an empty page: one page searches 250,000 entries of the log at most, about three days. - `coverage` says since when each marketplace is recorded, `gaps` what is missing after that. - A page counts as 1 request per 100 events of `limit`. What to know about events: - Store events by `id`. The same event can arrive more than once, and a correction has the same `id` and a higher `revision`: keep the highest. - The type `removed` means that the event did not happen: events come from processed transactions, not finalized ones, and in rare cases the chain drops one afterwards. Delete what you keep under that `id`, and ignore it if you have nothing. It can come days later, through every filter that let the event through. - Volt checks sales for this. A listing, price change or delisting is only removed when its transaction also had a sale. - For the order on the chain sort by `slot`, `transaction_index`, `outer_instruction_index` and `inner_instruction_index`, with null first in the last one. - Different filters must all match, and any value within one filter. - Not included: offers, listings reserved for one buyer, and listings that end without a transaction of their own marketplace (expired, or the NFT was moved or burned). */
  "/events": {
    args: {
      /** Only these collections: up to 50 Volt collection ids or on-chain addresses, comma-separated. */
      collections?: string;
      /** Only events with one of these wallets as buyer or seller: up to 25 addresses, comma-separated. */
      wallets?: string;
      /** Only these types, comma-separated: `sale`, `listing`, `listing_update`, `delisting`, `removed`. All of them by default. */
      types?: string;
      /** Only these marketplaces, comma-separated: `magic_eden`, `tensor`, `opensea`, `orbis`, `phygitals`, `collector_crypt`. By default all but `phygitals`, `collector_crypt`, which sell tokenised cards in high volume; nearly every Phygitals sale is the operator buying a card back. With `collections` or `wallets` the default is all of them. */
      marketplaces?: string;
      /** Page size. */
      limit?: number;
      /** next_cursor of the previous page, or the id of an event of the stream. */
      cursor?: string;
    };
    answer: EventList;
  };
}

export type InstantKey = {
  /** The key. Send it as the x-api-key header (or Authorization: Bearer). Shown only once; Volt keeps only its hash. */
  key: string;
  /** Names the key without revealing it, e.g. in a support request. */
  id: string;
  kind: "instant";
  /** What the key allows: reading public market data on this API and the MCP server. No wallet identity, private data or trading. */
  scope: "market.read";
  created_at: string;
  /** The key stops working at this time, 30 days after it was created. A request with it then answers 401, and the message says that it expired. */
  expires_at: string;
  limits: {
    /** Requests per minute with this key. The API and the MCP server are counted separately. */
    requests_per_minute: number;
    /** Requests per minute for all instant keys issued to the same network address together (an IPv4 address or an IPv6 /64). */
    requests_per_minute_per_issuing_address: number;
  };
  docs_url: string;
};

export type PurchaseRequest = {
  /** The wallet that pays, signs and receives the NFT. */
  buyer: string;
  /** The most the purchase may cost: the price and every fee and royalty. The network fee and rent come on top. */
  max_total_lamports: number;
  /** Set it if your wallet can sign version 1 transactions. The purchase of some compressed NFTs fits only into one. */
  accept_transaction_v1?: boolean;
};

export type Purchase = {
  /** The transaction, in base64. The buyer's signature is missing. */
  transaction: string;
  /** The version of the transaction. 1 only if you accept it. */
  transaction_version: "legacy" | 0 | 1;
  /** True when Magic Eden has signed it too, which it does for its pools. Any change to such a transaction makes it invalid. */
  cosigned: boolean;
  /** After this block height the transaction can no longer go through. null when it is not known. */
  last_valid_block_height: number | null;
  marketplace: "magic_eden" | "tensor" | "orbis" | "opensea";
  /** direct: a seller's listing. pool: a liquidity pool, whose price moves after each sale. */
  listing_type: "direct" | "pool";
  /** The price, without fees that the buyer pays on top. null when the test run did not show it. */
  price_lamports: number | null;
  /** The marketplace's fee, 0 when it comes out of the price. null when the test run did not show it. */
  marketplace_fee_lamports: number | null;
  /** The pool's fee, 0 for a direct listing. null when the test run did not show it. */
  lp_fee_lamports: number | null;
  /** The royalty, 0 when there is none or when it comes out of the price. null when the test run did not show it. */
  royalty_lamports: number | null;
  /** The price with all fees and royalties, as the test run paid it. null when the test run did not show it. */
  expected_total_lamports: number | null;
  /** The most this transaction can pay, never above max_total_lamports. If the price rises after you got it, the purchase still goes through up to this amount. */
  highest_total_lamports: number;
  /** Solana's fee for the transaction. It is also due when the purchase fails on the chain. */
  network_fee_lamports: number;
  /** SOL that stays in new small accounts. Negative when the purchase gives some back. null when the test run did not show it. */
  rent_lamports: number | null;
  /** What the purchase puts into your Magic Eden escrow and does not use. It stays yours there. */
  left_in_escrow_lamports: number;
  /** What the wallet must hold for the purchase to go through, including what it gets back at the end. null when the test run did not show it. */
  wallet_needs_lamports: number | null;
};

export type PurchaseError = {
  error: {
    code: "not_listed" | "price_above_maximum" | "insufficient_funds" | "not_buyable_here";
    /** Human-readable explanation. */
    message: string;
    docs_url: string;
    /** With price_above_maximum and insufficient_funds: what the purchase costs now. */
    expected_total_lamports?: number;
    /** With price_above_maximum: the lowest max_total_lamports that works. It can be a little above the cost, because marketplaces check their limits differently. */
    lowest_max_total_lamports?: number;
    /** With insufficient_funds: the least the wallet must hold. Rent for a new account can come on top. */
    wallet_needs_at_least_lamports?: number;
    /** With not_buyable_here. `frozen`: the NFT is locked. transfer_rules: its collection does not allow this sale. token_priced: it is listed for another token than SOL. needs_transaction_v1: send accept_transaction_v1 if your wallet can sign those. marketplace_unsupported: Volt cannot prepare this kind of purchase. simulation_failed: the test run failed. */
    reason?: "frozen" | "transfer_rules" | "token_priced" | "needs_transaction_v1" | "marketplace_unsupported" | "simulation_failed";
    /** With not_buyable_here: the NFT's page on Volt. */
    volt_url?: string;
  };
};

export type Collection = {
  /** Volt's id for the collection (a readable slug where one exists). Use it in other endpoints and in the url. */
  id: string;
  name: string;
  /** A small cached icon. */
  image_url: string | null;
  /** On-chain identities of the collection (collection NFT, Core collection, or verified creator), when known. */
  addresses: Array<string>;
  /** The collection's page on Volt. */
  url: string;
  /** Floor price as a buyer pays it: the cheapest listing's checkout price on its marketplace, including the marketplace and royalty charges that marketplace adds for the buyer (for Magic Eden direct listings, the list price, since its fees are seller-side). Null when nothing is listed. Refreshed by the indexer, so it can trail the live book briefly. */
  floor_all_in_lamports: number | null;
  /** floor_all_in_lamports in SOL. */
  floor_all_in_sol: number | null;
  /** Best collection-wide offer Volt considers live, before fees (offers proven unfillable, and stale pool offers Magic Eden has not confirmed, are left out). Null when there is none. */
  top_bid_lamports: number | null;
  /** top_bid_lamports in SOL. */
  top_bid_sol: number | null;
  /** Active listings across marketplaces. */
  listed_count: number;
  /** 24h volume against the previous 24h, as a fraction (0.18 = +18%). 1 when the previous 24h had no volume; 0 when unknown. */
  change_24h: number;
  /** Per time window (SOL traded): 0 means no sale Volt recorded in that window. "all" covers every sale Volt has recorded for the collection since it began tracking it. 30d and 90d come from a job over the durable sales archive that runs every 30 minutes, so they can lag by that much. */
  volume_sol: {
    "1h": number;
    "3h": number;
    "6h": number;
    "24h": number;
    "7d": number;
    "30d": number;
    "90d": number;
    all: number;
  };
  /** Per time window (number of sales): 0 means no sale Volt recorded in that window. "all" covers every sale Volt has recorded for the collection since it began tracking it. 30d and 90d come from a job over the durable sales archive that runs every 30 minutes, so they can lag by that much. */
  sales: {
    "1h": number;
    "3h": number;
    "6h": number;
    "24h": number;
    "7d": number;
    "30d": number;
    "90d": number;
    all: number;
  };
};

export type CollectionDetail = {
  /** Volt's id for the collection. */
  id: string;
  name: string;
  image_url: string | null;
  /** On-chain identities of the collection, when known. */
  addresses: Array<string>;
  url: string;
  /** As in Collection. Null when nothing is listed or when unknown (a cold book, or figures not computed yet). */
  floor_all_in_lamports: number | null;
  floor_all_in_sol: number | null;
  /** As in Collection. Null when there is no live offer or when unknown. */
  top_bid_lamports: number | null;
  top_bid_sol: number | null;
  /** Active listings; null when unknown (a cold book, or figures not computed yet), never a stand-in zero. */
  listed_count: number | null;
  /** As in Collection; null when unknown. */
  change_24h: number | null;
  /** Null when unknown (a cold book, or figures not computed yet). */
  volume_sol: {
    "1h": number;
    "3h": number;
    "6h": number;
    "24h": number;
    "7d": number;
    "30d": number;
    "90d": number;
    all: number;
  } | null;
  /** Null when unknown (a cold book, or figures not computed yet). */
  sales: {
    "1h": number;
    "3h": number;
    "6h": number;
    "24h": number;
    "7d": number;
    "30d": number;
    "90d": number;
    all: number;
  } | null;
  /** live: Volt keeps this collection's listings and offers current. cold: Volt is not tracking it live right now (prices, counts and volumes are null, not zero). */
  book_state: "live" | "cold";
  /** Whether Volt's full item list and trait index for the collection are built: ready, refreshing (built; an update is due), building (first build running) or not_indexed. */
  index_state: "ready" | "refreshing" | "building" | "not_indexed";
  /** Current item count, where the collection standard exposes it (Metaplex Core); otherwise null. */
  supply: number | null;
  /** When these figures last changed (the indexer rewrites them only on change, so a quiet collection shows an older time with current figures). */
  updated_at: string | null;
};

export type Listing = {
  /** The NFT's mint (asset id). */
  mint: string;
  name: string | null;
  image_url: string | null;
  /** The NFT's page on Volt. */
  url: string;
  marketplace: "magic_eden" | "tensor" | "orbis" | "opensea";
  /** direct: a seller's listing. pool: a liquidity pool's ask (its price moves after each sale). */
  listing_type: "direct" | "pool";
  /** The seller's wallet; for pool asks, the pool's address. */
  seller: string | null;
  /** Listed (quoted) price in lamports; null for stablecoin-priced listings (see price_amount). */
  price_lamports: number | null;
  price_sol: number | null;
  /** What a buyer pays at checkout: the listed price plus the marketplace and royalty charges that marketplace adds for the buyer. Null for stablecoin-priced listings (see all_in_amount). */
  all_in_lamports: number | null;
  all_in_sol: number | null;
  /** Set for listings priced in a stablecoin (USDC, USDT); null for SOL. */
  currency: {
    mint: string;
    symbol: string;
    decimals: number;
  } | null;
  /** Listed price in the currency's base units (a decimal string), for stablecoin listings. */
  price_amount: string | null;
  /** Checkout price in the currency's base units, for stablecoin listings. */
  all_in_amount: string | null;
  /** Charges included in the all-in price, in basis points (100 = 1%). A royalty_bps of 0 means that no royalty is included: the NFT has none, the marketplace does not charge it for this listing, or Volt could not read it. */
  fees: {
    royalty_bps: number;
    taker_fee_bps: number;
    lp_fee_bps: number;
  };
  /** Solana slot when it was listed. */
  listed_slot: number | null;
  /** Statistical rarity rank (1 = rarest), when computed. */
  rarity_rank: number | null;
  /** Traits: trait type -> value (one value per type; see traits). */
  attributes: Record<string, string>;
  /** Every trait, sorted by trait type. A type can appear more than once (some collections list several values of one type); its values keep their metadata order. attributes keeps one value per type, and a trait filter matches any of them. */
  traits: Array<{
    trait_type: string;
    value: string;
  }>;
  /** Token standard (e.g. NonFungible, ProgrammableNonFungible, MplCoreAsset, cNFT). */
  standard: string | null;
  /** True when Volt has not loaded this NFT's name, image and traits yet. When false, Volt may still have only the name: empty attributes do not prove that the NFT has no traits. */
  metadata_pending: boolean;
};

export type ListingList = {
  data: Array<Listing>;
  next_cursor: string | null;
  /** False when listings can be missing: the book is cold; a price filter could not be applied to stablecoin listings because Volt has no fresh SOL rate, so they are left out; a trait type in the filter has too many values for Volt to keep, so nothing is returned; or more listings exist than this answer can deliver without a cursor key. */
  complete: boolean;
};

export type CollectionNftList = {
  data: Array<Nft>;
  /** Null at the end. A page can be short or empty and still have one. */
  next_cursor: string | null;
  /** Whether following next_cursor to null gives every NFT that matches, as far as Volt can tell. When false, incomplete_reasons says why. Even when true, unlisted NFTs minted since Volt last read the whole collection can be missing for a while. With listed=true, or a price filter, and no other filter or sort, it is about the listings alone. */
  complete: boolean;
  /** not_indexed: Volt has not read the whole collection yet, so NFTs are missing. too_large: the collection has more than 100,000 NFTs or 50,000 listings, which Volt does not read in full, so NFTs are missing. nfts_missing: another count, such as the collection's size on chain, is higher than the number of NFTs in Volt's list. changes_pending: the collection changed since Volt last read it whole and Volt has no recent count of its NFTs, so NFTs may be missing. trait_not_covered: a trait filter names a type with too many different values for Volt to filter by, so data is empty and what matches is unknown. not_tracked: listed or a price filter was given and Volt does not follow this collection's listings, so data is empty and what is listed is unknown. sol_rate_unavailable: a price filter was given and stablecoin-priced listings could not be compared, so they are left out. New values may be added. */
  incomplete_reasons: Array<"not_indexed" | "too_large" | "nfts_missing" | "changes_pending" | "trait_not_covered" | "not_tracked" | "sol_rate_unavailable">;
  /** NFTs on this page whose ownership.state is not live: Volt cannot confirm that they still exist. Mostly compressed NFTs outside Volt's ownership index, some of which may be burned. */
  unverified: number;
};

export type Bid = {
  /** The offer's on-chain id (pool or bid account). */
  id: string;
  kind: "collection" | "trait";
  marketplace: "magic_eden" | "tensor" | "opensea" | "other";
  /** pool: an AMM pool buying at its current curve price (later fills can be lower). */
  bid_type: "direct" | "pool";
  /** Offer price for one NFT. */
  price_lamports: number;
  price_sol: number;
  /** What a seller receives for one NFT after marketplace fees and royalties (royalties only when net_includes_royalty is true). */
  net_lamports: number;
  net_sol: number;
  /** How many NFTs the offer can buy now. Offers with the same funding_account draw on one balance. */
  quantity: number;
  /** The wallet making the offer. */
  bidder: string | null;
  /** The shared account funding this offer (a Tensor margin account or a Magic Eden shared escrow); null when the offer holds its own funds. */
  funding_account: string | null;
  /** True when Volt holds current on-chain evidence that the offer can pay: the streamed balance of its funding account, its own escrow as streamed (pools, and Tensor/OpenSea bids holding SOL in their bid account), or, for offers outside the on-chain book, a funding check under 30 s old. False means not verified, not unfunded. */
  funding_verified: boolean;
  /** For trait offers, the traits that qualify an NFT: it needs, for every trait type listed, one of the values listed for that type. null for collection offers. */
  traits: Array<{
    type: string;
    value: string;
  }> | null;
};

export type BidList = {
  collection_bids: Array<Bid>;
  trait_bids: Array<Bid>;
  /** False when some offers are not loaded or only partly (incomplete_sources). */
  complete: boolean;
  /** Offers Volt has not loaded, or only partly: order_book (the collection is not tracked live), magic_eden_pools, tensor_trait_bids, magic_eden_trait_pools (Volt looks for them among the best 240 offers and shows 16). */
  incomplete_sources: Array<"order_book" | "magic_eden_pools" | "tensor_trait_bids" | "magic_eden_trait_pools">;
  /** True when a list reached its 200-offer cap, so more may exist. */
  truncated: boolean;
  /** True when the collection's royalty is known and included in net. False when it is unknown or recorded as 0 (possibly not looked up yet): net may then leave it out and be an upper bound. */
  net_includes_royalty: boolean;
};

export type Liquidity = {
  /** When Volt read its order book for this answer. */
  observed_at: string;
  /** How current the order book was, as in /v1/status. */
  index: {
    status: "ok" | "degraded" | "stale";
    indexed_slot: number | null;
    slot_lag: number | null;
    heartbeat_at: string | null;
  };
  asks: LiquidityAsks;
  bids: LiquidityBids;
  /** All-in floor minus best gross offer. Negative when an offer is higher. Null when either is unknown. */
  spread: {
    lamports: number;
    sol: number;
    percent_of_floor: number;
  } | null;
};

export type LiquidityAsks = {
  /** False when a number is null because Volt could not read or price every listing it needs. */
  complete: boolean;
  /** Cheapest all-in price, with marketplace fees and royalties. */
  floor_all_in_lamports: number | null;
  floor_all_in_sol: number | null;
  /** Cost of buying the cheapest 1, 5 and 10 NFTs priced in SOL. */
  purchase_cost: Array<{
    items: 1 | 5 | 10;
    /** Cost of the cheapest listings together, with marketplace fees and royalties. Network fees are not included. */
    all_in_lamports: number | null;
    all_in_sol: number | null;
    /** Why the numbers are null, or null when they are not. not_enough_listings: Fewer listings can be bought in SOL. royalty_unknown: Volt does not know the royalty of a listing this number needs. too_many_listings: More listings than one request reads. transfers_frozen: The collection's transfers are frozen, so nothing can be bought. not_loaded: Volt is not tracking the collection live. */
    reason: "not_enough_listings" | "royalty_unknown" | "too_many_listings" | "transfers_frozen" | "not_loaded" | null;
  }>;
  /** Listings close to the floor. Each band includes the smaller ones. */
  depth: Array<{
    /** At most this far above the floor. */
    within_percent: 5 | 10 | 20;
    listings: number | null;
    /** What these listings cost together. */
    all_in_lamports: number | null;
    all_in_sol: number | null;
    /** Why the numbers are null, or null when they are not. not_enough_listings: Fewer listings can be bought in SOL. royalty_unknown: Volt does not know the royalty of a listing this number needs. too_many_listings: More listings than one request reads. transfers_frozen: The collection's transfers are frozen, so nothing can be bought. not_loaded: Volt is not tracking the collection live. */
    reason: "not_enough_listings" | "royalty_unknown" | "too_many_listings" | "transfers_frozen" | "not_loaded" | null;
  }>;
  left_out: {
    /** Listings priced in USDC or USDT. */
    token_priced: number | null;
    /** Further listings of pools already counted once, among the listings read. Their price may change after the first sale. */
    pool_reprices: number | null;
  };
};

export type LiquidityBids = {
  /** False when Volt has not loaded every collection offer, so better or more offers may exist. */
  complete: boolean;
  incomplete_sources: Array<"order_book" | "magic_eden_pools">;
  /** When Volt last loaded Magic Eden's list of pools. Null when it is not loaded. */
  magic_eden_checked_at: string | null;
  /** Highest collection offer with evidence that it can pay. */
  best_gross_lamports: number | null;
  best_gross_sol: number | null;
  /** Funded collection offers close to the best one. Each band includes the smaller ones. */
  depth: Array<{
    /** At most this far below the best offer. */
    within_percent: 5 | 10 | 20;
    /** NFTs these offers can pay for. */
    quantity: number | null;
    /** What the buyers would pay for them together, before the seller's fees and royalties. */
    gross_lamports: number | null;
    gross_sol: number | null;
    /** Why the numbers are null, or null when they are not. no_verified_offer: No offer Volt knows has evidence that it can pay. too_many_offers: More offers than one request reads. not_loaded: Volt is not tracking the collection live. */
    reason: "no_verified_offer" | "too_many_offers" | "not_loaded" | null;
  }>;
  /** NFTs asked for but not counted, at prices at or above the 20% band (all prices when there is no best offer). Null when that band needs more offers than one request reads. */
  left_out: {
    /** Offers without evidence that they can pay. */
    unverified_funding: number | null;
    /** The offer's account cannot also pay for these after its better-priced offers. */
    shared_funding: number | null;
    /** Further purchases by a pool whose price may change after the first. */
    pool_reprices: number | null;
    /** Offers for NFTs with given traits. Null when Volt has not loaded all of them. */
    trait_offers: number | null;
  };
};

export type CollectionRankingList = {
  /** When the figures were calculated, about every 30 minutes. Sales after it are not in them. The same on every page of one listing. */
  as_of: string;
  window: "24h" | "7d" | "30d" | "90d";
  sort: "volume" | "sales" | "buyers";
  /** The marketplaces whose sales are counted. Volt has recorded them for the whole window. Not counted: sales paid in a token on Magic Eden, or in one other than USDC on Tensor and OpenSea (in any token before 25 November 2026, except in the main Phygitals collection), most sales of Token-2022 NFTs, compressed NFTs sold to Magic Eden pools, and Magic Eden sales outside its pools of NFTs made with its older royalty standard, Open Creator Protocol. */
  marketplaces: Array<"magic_eden" | "tensor" | "opensea" | "orbis" | "phygitals" | "collector_crypt">;
  /** Marketplaces left out because Volt has recorded them for only a part of the window. A shorter window may include them. */
  marketplaces_not_counted: Array<{
    marketplace: "magic_eden" | "tensor" | "opensea" | "orbis" | "phygitals" | "collector_crypt";
    /** First UTC day from which Volt has recorded this marketplace in full. */
    recorded_since: string;
  }>;
  /** Collections in this ranking, across all pages. */
  total: number;
  data: Array<CollectionRanking>;
  /** Pass as cursor for the next page; null on the last page. Works for two hours after as_of. */
  next_cursor: string | null;
};

export type CollectionRanking = {
  rank: number;
  /** Volt collection id, for the other collection endpoints. */
  id: string;
  name: string;
  image_url: string | null;
  /** On-chain collection address(es), when known. */
  addresses: Array<string>;
  /** The collection's page on Volt. */
  url: string;
  /** Market turnover: the prices of all counted sales. Of those paid in a token, only sales in USDC on Phygitals, Collector Crypt, Tensor and OpenSea are counted, at their SOL value at the time of the sale. */
  volume_sol: number;
  sales: number;
  /** Distinct wallets that bought. One person can use several wallets, and a marketplace that buys with a wallet of its own counts as one. */
  buyers: number;
  /** Price of the largest single sale. */
  largest_sale_lamports: number;
  largest_sale_sol: number;
  /** The largest sale's part of the volume. A high value means that the volume rests on one sale. From 0 to 1, rounded to four decimals. */
  largest_sale_share: number;
  /** The part of the volume bought by the one wallet that bought for most. A high value means that the figures rest on one wallet. From 0 to 1, rounded to four decimals. */
  top_buyer_share: number;
};

export type CommunityBoard = {
  /** UTC cutoff for this daily holder snapshot. */
  as_of: string;
  /** Start of available mint history in UTC. Null when unavailable. A window must be fully covered to include mints. */
  mint_coverage_since: string | null;
  /** An ownership index has pending repairs. Only confirmed holdings count. */
  repairing: boolean;
  /** The default (other_mints) counts every observed NFT purchase and sale, including trades in this collection and trades with no known collection. Mints count only in other verified collections tracked by Volt. Use other to count trades only in other collections tracked by Volt, or all to include every observed mint as well. */
  scope: "other_mints" | "other" | "all";
  /** Trailing activity window ending at as_of. */
  window: "7d" | "30d" | "90d";
  /** active_wallets ranks by the number of active wallets and volume by volume_sol. Every other option ranks by the share of current holders in that category. Highest first. */
  sort: "active" | "buyers" | "sellers" | "minters" | "collectors" | "dormant" | "active_wallets" | "volume";
  /** Page of 25 communities. Follow next_page until null. */
  page: number;
  min_wallets: 100;
  /** Eligible communities across all pages. */
  total: number;
  next_page: number | null;
  rows: Array<{
    rank: number;
    id: string;
    address: string;
    name: string;
    /** Distinct current holder wallets. Divide each activity count by this number to get its share. */
    wallets: number;
    /** Distinct wallets that bought, sold or minted an NFT in this scope. Trades only when minters is null. */
    active: number;
    /** Wallets that bought at least one NFT in this scope. */
    buyers: number;
    /** Wallets that sold at least one NFT in this scope. */
    sellers: number;
    /** Within this scope, Volt counts signed recipients of supported Core, Token Metadata and Bubblegum mints across Solana launchpads. Counts can miss custodial mints, print editions and multi-transaction flows even with a full window. Null when mint history is incomplete. */
    minters: number | null;
    /** Wallets that bought or minted in this scope without selling in it. Buyers without sales in this scope when minters is null. */
    collectors: number;
    /** Wallets with no observed activity in this scope. When minters is null, this includes wallets that only minted. */
    dormant: number;
    /** SOL traded in this scope by these wallets, purchases and sales together. A sale between two of them counts once. Sales paid in another currency, such as USDC, and mints are left out. */
    volume_sol: number;
  }>;
};

export type CommunityActivity = {
  /** UTC cutoff for this daily holder snapshot. */
  as_of: string;
  /** Start of available mint history in UTC. Null when unavailable. A window must be fully covered to include mints. */
  mint_coverage_since: string | null;
  /** An ownership index has pending repairs. Only confirmed holdings count. */
  repairing: boolean;
  /** The default (other_mints) counts every observed NFT purchase and sale, including trades in this collection and trades with no known collection. Mints count only in other verified collections tracked by Volt. Use other to count trades only in other collections tracked by Volt, or all to include every observed mint as well. */
  scope: "other_mints" | "other" | "all";
  id: string;
  address: string;
  name: string;
  /** Distinct current holder wallets. Divide each activity count by this number to get its share. */
  wallets: number;
  windows: {
    "7d": CommunityWindow;
    "30d": CommunityWindow;
    "90d": CommunityWindow;
  };
};

export type CommunityWindow = {
  /** Distinct wallets that bought, sold or minted an NFT in this scope. Trades only when minters is null. */
  active: number;
  /** Wallets that bought at least one NFT in this scope. */
  buyers: number;
  /** Wallets that sold at least one NFT in this scope. */
  sellers: number;
  /** Within this scope, Volt counts signed recipients of supported Core, Token Metadata and Bubblegum mints across Solana launchpads. Counts can miss custodial mints, print editions and multi-transaction flows even with a full window. Null when mint history is incomplete. */
  minters: number | null;
  /** Wallets that bought or minted in this scope without selling in it. Buyers without sales in this scope when minters is null. */
  collectors: number;
  /** Wallets with no observed activity in this scope. When minters is null, this includes wallets that only minted. */
  dormant: number;
  /** SOL traded in this scope by these wallets, purchases and sales together. A sale between two of them counts once. Sales paid in another currency, such as USDC, and mints are left out. */
  volume_sol: number;
  /** Tracked collections in this scope ranked by distinct buyers in this community. At least three buyers per collection. */
  top_buys: Array<{
    id: string;
    address: string;
    name: string;
    wallets: number;
  }>;
  /** Tracked verified collections in this scope ranked by distinct minters in this community. At least three minters per collection. Null when mint history is incomplete. */
  top_mints: Array<{
    id: string;
    address: string;
    name: string;
    wallets: number;
  }> | null;
};

export type HolderInsights = {
  /** Verified collection address. For a collection grouped by creator, the first verified creator's address. */
  address: string;
  /** UTC database snapshot time. Refreshed daily. */
  as_of: string;
  coverage: {
    core_slot: number;
    token_metadata_slot: number;
    /** An ownership index, including the compressed one, has pending repairs. Only confirmed holdings count, so counts may be low. */
    repairing: boolean;
    /** Tracked collection addresses with at least one qualifying holder in this snapshot. */
    collections: number;
    /** Confirmed NFTs excluded because their owner is off curve or the system address. */
    excluded_nfts: number;
  };
  /** Distinct on-curve owner addresses. A person may control multiple addresses. */
  wallets: number;
  /** NFTs owned by those addresses, not total supply. */
  nfts: number;
  distribution: {
    one: number;
    two_to_five: number;
    six_to_ten: number;
    eleven_plus: number;
  };
  /** NFTs owned by the ten largest included addresses, or all if fewer. */
  top_ten_nfts: number;
  /** Current holders seen as buyer or seller in any NFT sale in Volt’s archive in each trailing window. Null when the archive has no sale in the past day. */
  active: {
    "7d": number;
    "30d": number;
    "90d": number;
  } | null;
  /** Other tracked collections ranked by shared wallets, minimum three. Divide shared_wallets by wallets for the percentage. */
  also_hold: Array<{
    address: string;
    name: string;
    shared_wallets: number;
  }>;
  /** Up to 50 public owner addresses by NFT count, ties by ascending raw address bytes. Ten rows per page. Absent on snapshots predating rankings. */
  top_holders?: {
    /** Number ranked across all pages. */
    total: number;
    page: number;
    next_page: number | null;
    rows: Array<{
      wallet: string;
      nfts: number;
      rank: number;
      /** Percent of NFTs held by included wallets, rounded to six decimals. */
      share_pct: number;
    }>;
  };
};

export type CollectionLaunches = {
  /** The on-chain collection address the launches mint into. */
  address: string;
  /** Verified LaunchMyNFT launches of this collection, oldest first by deployed_at, those without one last. At most 100. */
  launches: Array<{
    /** LaunchMyNFT's id of the launch. https://launchmynft.io/v1/collections/{id} answers its public record. */
    id: string;
    /** The launch's name on LaunchMyNFT, set by its creator. It can differ from the collection's. */
    name: string | null;
    /** The launch's page on LaunchMyNFT. */
    mint_page: string;
    /** How many NFTs this launch may mint in all, as configured at observed_at. It can be lowered or raised after the launch, and creators often lower it to minted to end one, so it is not the size at launch. Null when editions is true. */
    launch_limit: number | null;
    /** NFTs minted through this launch up to observed_at. Burned ones still count. */
    minted: number;
    /** True for an editions launch, which has no limit: launch_limit is then null. */
    editions: boolean;
    /** When LaunchMyNFT recorded the launch. Null when it did not. */
    deployed_at: string | null;
    /** launch_limit and minted are what the chain showed at this time. Read every few minutes while a launch is minting, otherwise hourly (daily for launches on LaunchMyNFT's earlier program). When the launch's account has been closed, this stays the last time it was seen. */
    observed_at: string;
  }>;
  /** Number of verified launches. */
  total: number;
  /** Other mint machines on chain that name this collection but are not verified launches of it. Anyone can create one, so this says nothing about the collection. */
  unverified: number;
};

export type History = {
  hours: number;
  points: Array<{
    /** Start of the interval. */
    time: string;
    interval_minutes: 10 | 60;
    volume_lamports: number;
    volume_sol: number;
    sales: number;
    /** All-in buy-now floor; null when not recorded for the interval. */
    floor_all_in_lamports: number | null;
    floor_all_in_sol: number | null;
    /** Listings; null when not recorded for the interval. */
    listed: number | null;
  }>;
};

export type Nft = {
  mint: string;
  name: string | null;
  image_url: string | null;
  /** The NFT's page on Volt; null when its collection is no longer in Volt's directory. */
  url: string | null;
  /** Null only for an NFT Volt knows from its state index alone (no market data) that has no collection. */
  collection: {
    id: string;
    name: string | null;
    /** False when Volt no longer tracks the collection live (or never did): listing and rarity_rank are then null. When the collection is also gone from Volt's directory, id is Volt's internal key (which /collections/{id} answers with 404) and url is null; for an NFT Volt knows from its state index alone, id is the on-chain collection address. */
    tracked: boolean;
  } | null;
  standard: string | null;
  /** Trait type -> value (one value per type; see traits). */
  attributes: Record<string, string>;
  /** Every trait, sorted by trait type. A type can appear more than once (some collections list several values of one type); its values keep their metadata order. attributes keeps one value per type, and a trait filter matches any of them. */
  traits: Array<{
    trait_type: string;
    value: string;
  }>;
  rarity_rank: number | null;
  /** True when Volt has no metadata for this NFT yet. When false, Volt may still have only the name: empty attributes do not prove that the NFT has no traits. */
  metadata_pending: boolean;
  /** The current buyable listing; null when not listed (or unknown: see listing_known). */
  listing: Listing | null;
  /** False when Volt does not track the collection live: listing is then null without meaning the NFT is not listed. An order-book read error answers 503. */
  listing_known: boolean;
  last_sale: Sale | null;
  /** False when Volt's sales archive did not answer: last_sale is then null without meaning the NFT never sold. */
  last_sale_known: boolean;
  /** Current ownership from the state index. Check ownership_known when this is null. */
  ownership: NftOwnership | CompressedOwnership | null;
  ownership_reason?: "tree_not_published";
  /** False while the index cannot answer for this NFT (being built, rebuilt or unreachable): ownership is then null without meaning the mint is not an NFT. */
  ownership_known: boolean;
};

export type CompressedOrigin = {
  tree: string;
  leaf_index: number;
};

export type CompressedOwnership = {
  standard: "compressed";
  tree: string;
  leaf_index: number;
  through: number;
  /** Decimal sequence number, if observed. */
  seq: string | null;
  state: "live" | "empty" | "unknown";
  owner_known?: boolean;
  owner?: string | null;
  delegate?: string | null;
  frozen?: boolean;
  metadata_known?: boolean;
  collection?: string | null;
  verified_creators?: Array<string>;
  name?: string | null;
  uri?: string | null;
  empty_reason?: string;
  last_holder?: string | null;
  /** Unverified DAS evidence. */
  claim?: {
    reason?: string | null;
    owner?: string | null;
  } | null;
};

export type NftOwnership = {
  origin?: CompressedOrigin | CompressedOwnership;
  standard: "core" | "token_metadata";
  /** live: it exists and owner names its holder. burnt: it was held and its supply is now zero. zero_supply: its supply is zero and the index never saw it held (never minted, or burnt before the index saw it). unknown while a repair of this NFT is pending (refreshing). */
  state: "live" | "burnt" | "zero_supply" | "unknown";
  /** The wallet that holds it; null when burnt, unknown or refreshing. */
  owner: string | null;
  /** Present for Token Metadata: the token account that holds it (a program's vault shows as itself); null when owner is null. */
  token_account?: string | null;
  /** True when the holder cannot transfer the NFT: a frozen token account (a programmable NFT, or one locked by a staking or marketplace program), or for MPL Core a frozen FreezeDelegate or PermanentFreezeDelegate plugin on the asset, or on its collection for a type the asset does not have itself. Null when not known. */
  frozen: boolean | null;
  /** The account allowed to transfer the NFT on the holder's behalf: the token account's delegate, or for MPL Core the TransferDelegate plugin's authority (permanent delegates set by the creator are not reported). Null when there is none, or not known when frozen is null. */
  delegate: string | null;
  /** The Core collection address or verified Token Metadata collection mint; null for none or while membership is not yet certain. */
  collection: string | null;
  /** Present for Token Metadata. True for a programmable NFT or programmable edition. */
  programmable?: boolean;
  /** Present for programmable NFTs, as in GET /v1/wallets/{address}/nfts. Null when the TokenRecord is missing or unverified. */
  token_record?: {
    state: "unlocked" | "locked" | "listed";
    delegate: string | null;
    /** Raw TokenDelegateRole value when known. */
    delegate_role: number | null;
  } | null;
  /** A repair of this NFT is pending in the index: owner is withheld until it settles. */
  refreshing: boolean;
  /** The slot the index's answer for this standard describes. It is in the past: check on-chain before granting anything on it. */
  published_through: number;
};

export type WalletListingList = {
  data: Array<{
    collection: {
      id: string;
      name: string | null;
    };
    mint: string;
    name: string | null;
    image_url: string | null;
    url: string;
    marketplace: "magic_eden" | "tensor" | "orbis" | "opensea" | "other";
    /** The listed price (before buyer fees); null when priced in a token. */
    price_lamports: number | null;
    price_sol: number | null;
    currency: {
      mint: string;
      symbol: string | null;
      decimals: number | null;
    } | null;
    /** The token amount in base units, for token-priced listings. */
    price_amount: string | null;
    listed_slot: number | null;
  }>;
  next_cursor: string | null;
  /** False while the wallet index is still building. A page can hold fewer rows than limit while next_cursor is set (Volt examines a bounded number of index entries per request); keep following next_cursor. */
  complete: boolean;
  index_state: "ready" | "building";
};

export type WalletOfferList = {
  data: Array<{
    collection: {
      id: string;
      name: string | null;
    };
    id: string;
    marketplace: "magic_eden" | "tensor" | "other";
    bid_type: "direct" | "pool";
    scope: "collection" | "mint" | "trait";
    /** For an offer on one NFT, its mint. */
    mint: string | null;
    price_lamports: number;
    price_sol: number;
    quantity: number;
    funding_account: string | null;
    /** As in /collections/{id}/bids: Volt holds current on-chain evidence that the offer can pay. */
    funding_verified: boolean;
  }>;
  next_cursor: string | null;
  /** False while the wallet index is still building. A page can hold fewer rows than limit while next_cursor is set (Volt examines a bounded number of index entries per request); keep following next_cursor. */
  complete: boolean;
  index_state: "ready" | "building";
};

export type WalletNftList = {
  data: Array<WalletNft>;
  next_cursor: string | null;
  ineligible?: Array<{
    mint: string;
    reason: "delegated";
  }>;
  ineligible_truncated?: boolean;
  /** What the index holds for this request, on the first page only (null on later pages), and null when the wallet holds more than 100,000 matching NFTs. A null here says nothing about any collection: ask with collections. Unsettled NFTs are not counted. */
  counts: {
    /** Matching NFTs across all pages. */
    total: number;
    /** With collections: one entry per requested collection in the order requested, zeros included. Without: the wallet's collections, largest first, at most 500; assets without a collection are one entry with collection null. */
    collections: Array<{
      collection: string | null;
      count: number;
    }>;
    /** Gate matches per requested ID in request order, including zeros. A mint counts once per matching ID. Check coverage.gate for completeness. */
    ids?: Array<{
      id: string;
      count: number;
    }>;
    creators?: Array<{
      creator: string;
      count: number;
    }>;
    /** The wallet holds NFTs in more collections than listed. A collection that is not listed is then unknown, not zero. */
    collections_truncated: boolean;
  } | null;
  /** Applies only to regular holdings at coverage.published_through. For gates use coverage.gate instead. When false (incomplete_reasons says why), absence is unknown, and after a gap a row can be out of date too. */
  complete: boolean;
  /** Why complete is false: gaps (a slot range was not captured, coverage.gaps), unsettled (coverage.unsettled lists NFTs that may belong here), refreshing (a new baseline is being applied, so answers at the same slot can still change), missing_token_record (a programmable holding in this wallet has unknown lock or delegate information), pagination_unavailable (more rows exist but this server cannot issue cursors). */
  incomplete_reasons: Array<"gaps" | "unsettled" | "refreshing" | "missing_token_record" | "pagination_unavailable" | "token_metadata_creators_not_indexed" | "token_metadata_creators_partial" | "compressed_filter_partial" | "gate_by_standard">;
  coverage: NftCoverage;
};

export type WalletNft = {
  /** The NFT's address. For MPL Core this is the asset account, which is also the account that holds it (there is no token account). */
  mint: string;
  standard: "core" | "token_metadata" | "compressed";
  tree?: string;
  leaf_index?: number;
  /** Potential Token Metadata gate match requiring an independent creator check. */
  creators_unknown?: boolean;
  /** Present for Token Metadata holdings. True for a programmable NFT or programmable edition. */
  programmable?: boolean;
  /** Present for programmable NFTs. Null means the current holding's TokenRecord is missing or unverified. This state alone cannot establish transfer eligibility. */
  token_record?: {
    state: "unlocked" | "locked" | "listed";
    delegate: string | null;
    /** Raw TokenDelegateRole value when known. */
    delegate_role: number | null;
  } | null;
  /** The Core collection address or verified Token Metadata collection mint, or null for an asset without one. Usable as the id of /collections/{id} when Volt tracks the collection. */
  collection: string | null;
  /** Present for Token Metadata holdings: the token account that holds the NFT (a program's vault shows as itself). */
  token_account?: string | null;
  /** True when the holder cannot transfer the NFT: a frozen token account (a programmable NFT, or one locked by a staking or marketplace program), or for MPL Core a frozen FreezeDelegate or PermanentFreezeDelegate plugin on the asset, or on its collection for a type the asset does not have itself. Null when not known. */
  frozen: boolean | null;
  /** The account allowed to transfer the NFT on the holder's behalf: the token account's delegate, or for MPL Core the TransferDelegate plugin's authority (permanent delegates set by the creator are not reported). Null when there is none, or not known when frozen is null. */
  delegate: string | null;
};

export type CompressedFilter = {
  address: string;
  kind: "creator" | "collection";
  set: "gate_trees" | "discovered" | "indexed_trees" | "unknown";
  set_as_of: string | null;
  trees: number;
  partial: boolean;
  partial_reasons: Array<string>;
};

export type NftCoverage = {
  compressed_filters?: Array<CompressedFilter>;
  compressed_unsettled?: Array<{
    mint: string;
    tree: string;
  }>;
  compressed_unsettled_truncated?: boolean;
  gate?: {
    /** Complete only across the successful creator searches in compressed_filters. */
    compressed: "complete" | "partial";
    core: "complete" | "partial" | "not_accepted";
    token_metadata: "not_indexed" | "partial" | "complete";
    /** Matching holdings in this snapshot across all pages. Null on later pages or above budget. Absence requires a zero and complete coverage for that standard. */
    counts: {
      core: number;
      compressed: number;
      token_metadata?: number;
    } | null;
  };
  /** Every served regular standard has processed capture through at least this slot. Individual standards can be ahead. It is in the past; /status has the chain's slot and the indexer's heartbeat age to compare with. */
  published_through: number;
  /** The newest slot captured to disk; the difference is how far the index is behind its own log. */
  captured_through: number | null;
  /** Which NFT standards this answer includes. A standard that is not served is absent from data and counts, whatever the wallet holds. */
  standards: {
    core: {
      served: true;
      published_through?: number;
      /** The slot of the full scan of the chain this standard's index starts from; every asset that existed then is in it. */
      baseline_slot: number;
      /** A newer full scan is being applied. Until it is, complete is false. */
      refreshing: boolean;
    };
    token_metadata: NftStandardNotServed | {
      served: true;
      baseline_slot: number;
      published_through: number;
      /** Some observations still require verification. Absence is unknown. */
      refreshing: boolean;
    };
    token_2022: NftStandardNotServed;
    compressed: NftStandardNotServed | {
      served: boolean;
      through: number | null;
      published_age_seconds: number | null;
      stale: boolean;
    };
  };
  /** Slot ranges the index could not capture (at most 100). A transfer or burn inside one can be missing, in either direction. */
  gaps: Array<{
    from_slot: number;
    to_slot: number;
  }>;
  gaps_truncated: boolean;
  /** NFTs that name this wallet but are not in data, because the evidence about them conflicts (at most 100). Listed whatever the collections filter says: an NFT whose collection is uncertain could belong to any of them. */
  unsettled: Array<{
    mint: string;
    standard: "core";
    /** The last collection seen; it may be wrong. */
    collection: string | null;
    /** The holder is not confirmed: this wallet is the last holder seen or one of the candidates. */
    holder_unconfirmed: boolean;
    collection_uncertain: boolean;
  }>;
  unsettled_truncated: boolean;
};

export type NftStandardNotServed = {
  served: false;
  /** no_baseline: no full scan of this standard has been applied yet. not_enabled: indexed, not yet served by this endpoint. not_indexed: the index does not cover this standard. */
  reason: "no_baseline" | "not_enabled" | "not_indexed";
};

export type Sale = {
  /** The Solana transaction signature. */
  signature: string;
  /** Which sale within the transaction (a transaction can hold several). */
  instruction_index: number;
  collection: {
    id: string;
    name: string | null;
  };
  mint: string;
  /** The NFT's page on Volt. */
  url: string;
  marketplace: "magic_eden" | "tensor" | "opensea" | "orbis" | "phygitals" | "collector_crypt" | "other";
  sale_type: "direct" | "pool";
  /** buy: someone bought a listing. sell: someone sold into an offer or pool. null: not recorded (some older sales). */
  side: "buy" | "sell" | null;
  /** Sale price in lamports. For token-priced sales, the SOL value at sale time (see currency and price_amount for the exact token amount). */
  price_lamports: number | null;
  /** Recorded sale price in SOL used for volume. This may differ from the buyer’s payment. */
  price_sol: number | null;
  /** Collection sales only. Current indexed NFT name, or null when unavailable. Use mint for identity. */
  nft_name?: string | null;
  /** Collection sales only. Buyer payment for this trade including buyer-side fees and royalties, excluding network fees. Null for token-priced sales or when payment evidence is unavailable. */
  buyer_cost_lamports?: number | null;
  /** Collection sales only. The same buyer payment in SOL, or null when unknown. */
  buyer_cost_sol?: number | null;
  /** Set when the sale was priced in a token (e.g. USDC); null for SOL. */
  currency: {
    mint: string;
    symbol: string | null;
    decimals: number | null;
  } | null;
  /** The exact token amount in base units, for token-priced sales. */
  price_amount: string | null;
  buyer: string | null;
  seller: string | null;
  block_time: string;
};

export type SaleList = {
  data: Array<Sale>;
  next_cursor: string | null;
  complete: boolean;
};

/** An amount in the trade's currency, or null when the archive has no exact figure. Never estimated or converted. */
export type TradeAmount = {
  /** Exact base units (lamports for SOL). */
  amount: string;
  /** The same amount in whole units, rounded to a JSON number. Null when the token's decimals are unknown. */
  ui_amount: number | null;
} | null;

export type TradePurchase = {
  /** The Solana transaction signature. */
  signature: string;
  /** Which sale within the transaction. */
  instruction_index: number;
  block_time: string;
  marketplace: "magic_eden" | "tensor" | "opensea" | "orbis" | "phygitals" | "collector_crypt" | "other";
  sale_type: "direct" | "pool";
  /** The recorded sale price. */
  price: TradeAmount;
  /** What the wallet paid, including the buyer's fees and royalties. Null without payment evidence. For sales priced in a token it is known only when they are Collector Crypt's. */
  wallet_paid: TradeAmount;
};

export type TradeResale = {
  /** The Solana transaction signature. */
  signature: string;
  /** Which sale within the transaction. */
  instruction_index: number;
  block_time: string;
  marketplace: "magic_eden" | "tensor" | "opensea" | "orbis" | "phygitals" | "collector_crypt" | "other";
  sale_type: "direct" | "pool";
  /** The recorded sale price. */
  price: TradeAmount;
  /** What the wallet received, after the seller's fees and royalties. Null without payment evidence. For sales priced in a token it is known only when they are Collector Crypt's. */
  wallet_received: TradeAmount;
};

export type TradeReasonCounts = {
  total: number;
  /** A purchase and its resale in different currencies, or with a price missing. */
  incomparable_prices: number;
  /** The order of sales is unknown: several in one second, or next to such a group. */
  ambiguous_order: number;
  /** Sold without a recorded purchase before it, for example after a mint, a transfer in, or a purchase before history_from. */
  no_recorded_purchase: number;
  /** Bought without a recorded resale after it. The wallet may still hold the NFT. */
  no_recorded_resale: number;
  /** The wallet was both buyer and seller. */
  self_sale: number;
};

export type WalletTrade = {
  mint: string;
  collection: {
    id: string;
    name: string | null;
  };
  /** The NFT's page on Volt. */
  url: string;
  /** The currency of both sales. Two sales in different currencies are never paired. */
  currency: {
    /** The token's mint, or null for SOL. */
    mint: string | null;
    symbol: string | null;
    decimals: number | null;
  };
  purchase: TradePurchase;
  resale: TradeResale;
  /** Time between the two recorded sales. The wallet may not have held the NFT throughout. */
  seconds_between_sales: number;
  /** Resale price minus purchase price, before fees and royalties. */
  gross_price_difference: TradeAmount;
  /** wallet_received minus wallet_paid. Null unless both are known. Fees and royalties are already inside both amounts. Network fees, rewards and other wallet activity are not. */
  settlement_difference: TradeAmount;
};

export type WalletTradeList = {
  data: Array<WalletTrade>;
  /** What was examined. Set by the first page and repeated on the next ones. NFTs without a recorded sale by this wallet are not counted anywhere. */
  coverage: {
    /** Start of the period. Trades resold from here on are included. */
    from: string;
    /** End of the period: when the first page was read. It can be up to a minute old. */
    to: string;
    /** The oldest sales examined. Earlier purchases are unknown: normally this is where the archive starts. */
    history_from: string;
    /** True when the wallet has more than 50,000 recorded sales and only the latest were examined. */
    history_truncated: boolean;
    /** Trades in the period, on all pages. */
    trades: number;
    /** Distinct NFTs this wallet bought or sold in the period: nfts_with_trades plus nfts_without_trades.total. */
    nfts: number;
    nfts_with_trades: number;
    /** Distinct NFTs without a trade. One with several reasons counts once, under the first in this order: incomparable_prices, ambiguous_order, no_recorded_purchase, no_recorded_resale, self_sale. */
    nfts_without_trades: TradeReasonCounts;
    /** Sales in the period that are in no trade, on NFTs that do have one. */
    skipped_sales: TradeReasonCounts;
  };
  /** What the figures cannot show. */
  limitations: string;
  next_cursor: string | null;
  /** False when the wallet's history was cut (coverage.history_truncated) or more trades exist than this answer can deliver. */
  complete: boolean;
};

export type TraitList = {
  /** False when Volt cannot serve this collection's traits right now (see reason); traits is then empty and means nothing. */
  traits_available: boolean;
  /** Why traits are not available: cold (the trait index is not kept in memory; it is rebuilt when the collection is opened on Volt), stale (the index needs a rebuild that has not started), capped or too_large (too many trait values or listings to serve), not_indexed (the index is not built yet), unavailable. */
  reason: "cold" | "stale" | "capped" | "not_indexed" | "too_large" | "unavailable" | null;
  index_state: "ready" | "refreshing" | "building" | "not_indexed";
  traits: Array<{
    /** Trait type (e.g. Background). */
    type: string;
    /** Values, most common first. */
    values: Array<{
      value: string;
      /** NFTs with this value. */
      count: number;
      /** Of those, listed for sale (SOL-priced listings). */
      listed: number;
      /** All-in price (with marketplace and royalty fees) of the listing with the lowest quoted price among this value's listed NFTs, as on the website. It can name a listing that /listings leaves out as not buyable right now. null when none is listed or that listing's details are momentarily missing. */
      floor_all_in_lamports: number | null;
      floor_all_in_sol: number | null;
    }>;
  }>;
};

export type CollectionBatch = {
  data: Array<{
    /** As asked for. */
    id: string;
    /** What /collections/{id} answers; null when error says why there is none. */
    collection: CollectionDetail | null;
    error: BatchError;
  }>;
  /** False when an item is temporarily_unavailable or internal_error. Unknown and malformed ids do not make an answer incomplete. */
  complete: boolean;
};

export type NftBatch = {
  data: Array<{
    /** As asked for. */
    mint: string;
    /** What /nfts/{mint} answers; null when error says why there is none. */
    nft: Nft | null;
    error: BatchError;
  }>;
  /** False when an item is temporarily_unavailable or internal_error. Unknown and malformed ids do not make an answer incomplete. */
  complete: boolean;
};

/** Null when the item was read. */
export type BatchError = {
  /** not_found and invalid_parameter are about the id: asking again does not help. temporarily_unavailable and internal_error: ask again for these ids. */
  code: "invalid_parameter" | "not_found" | "temporarily_unavailable" | "internal_error";
  message: string;
} | null;

export type CollectionList = {
  data: Array<Collection>;
  /** Pass as cursor for the next page; null on the last page. */
  next_cursor: string | null;
  /** False when more items exist than this answer can deliver (for example a search with too many matches). */
  complete: boolean;
};

export type ApiError = {
  error: {
    /** Stable machine-readable code. New codes may be added; treat unknown ones like the HTTP status. */
    code: "invalid_parameter" | "invalid_api_key" | "not_found" | "method_not_allowed" | "rate_limited" | "internal_error" | "temporarily_unavailable" | "traits_refreshing" | "traits_unavailable" | "ranks_unavailable" | "holders_unavailable" | "holders_not_covered" | "no_verified_launch" | "launch_unavailable" | "community_unavailable" | "rankings_unavailable" | "index_unavailable" | "wallet_key_required" | "not_listed" | "price_above_maximum" | "insufficient_funds" | "not_buyable_here" | "busy" | "cursor_expired" | "log_reset";
    /** Human-readable explanation. */
    message: string;
    docs_url: string;
  };
};

export type Index = {
  name: string;
  api_version: string;
  description: string;
  links: {
    openapi: string;
    docs: string;
    status: string;
    api_keys: string;
    /** The read-only MCP server (Streamable HTTP): the same data as tools for AI agents. */
    mcp: string;
  };
};

export type Status = {
  api_version: string;
  /** `ok`: the index is current. `degraded`: it trails the chain. `stale`: the indexer's heartbeat is old; data may be minutes behind. */
  status: "ok" | "degraded" | "stale";
  /** Last Solana slot Volt has applied. */
  indexed_slot: number | null;
  /** Latest Solana slot the indexer has seen. */
  chain_slot: number | null;
  /** chain_slot minus indexed_slot (a slot is about 0.2 s). */
  slot_lag: number | null;
  /** When the indexer last reported. */
  heartbeat_at: string | null;
  /** Age of that report when this response was made (responses are cached for up to 5 s). */
  heartbeat_age_seconds: number | null;
};

export type Event = {
  /** Stays the same when the event is repeated or corrected. */
  id: string;
  /** Higher in a correction, which replaces the event. */
  revision: number;
  /** listing: listed, or Volt cannot tell whether it was listed before. listing_update: the price of a listing was changed. delisting: the owner cancelled it. sale: sold. removed: the event did not happen. previous.type is what it was, and the other fields still say what it said. */
  type: "sale" | "listing" | "listing_update" | "delisting" | "removed";
  collection: {
    /** Works in every endpoint that takes a collection. */
    id: string;
    /** Null when the collection has none, or resolved is false. */
    name: string | null;
    /** Almost always true. False: Volt could not look this collection up at that moment. Then id is Volt's internal id instead of the usual one, and name is null although the collection may have one. GET /collections/{id} with it returns both. */
    resolved: boolean;
  };
  mint: string;
  marketplace: "magic_eden" | "tensor" | "opensea" | "orbis" | "phygitals" | "collector_crypt" | "other";
  /** For a listing the owner. Can be a program's account, such as a pool. */
  seller: string | null;
  /** Sales only. */
  buyer: string | null;
  /** Sales only. buy: someone bought a listing. sell: someone sold into an offer or pool. Null when Volt cannot tell, as when a sale of a Magic Eden listing has no order in its transaction that shows it. */
  side: "buy" | "sell" | null;
  /** The marketplace's price in base units of currency: of the sale, or asked for. Null when the transaction does not show it, as for most delistings. For a sale into or out of a Tensor pool it leaves out the pool owner's margin. */
  amount: number | null;
  /** The token of the amounts. Null is SOL, in lamports. Says nothing when the amounts are null. */
  currency: {
    mint: string;
    symbol: string | null;
    decimals: number | null;
  } | null;
  /** Sales only. What the buyer paid with fees and royalties, when the transaction proves it. */
  buyer_paid: number | null;
  /** Sales only. What the seller received after fees and royalties, when the transaction proves it. */
  seller_received: number | null;
  /** The Solana transaction. */
  signature: string | null;
  /** Tells apart the events of one transaction. Not their order. */
  instruction_index: number | null;
  slot: number | null;
  /** The transaction's place in its block. Null for events that were added later. */
  transaction_index: number | null;
  /** Which instruction of the transaction, from 0. Null when Volt does not know it. */
  outer_instruction_index: number | null;
  /** Which of the instructions called under that one, from 0, as innerInstructions of Solana's RPC counts them. Null when it is the outer instruction itself, or outer_instruction_index is null. */
  inner_instruction_index: number | null;
  /** The chain's estimate, in whole seconds. Null when Volt does not know it, which can happen to a sale that was found later. */
  block_time: string | null;
  /** When Volt recorded this revision. */
  observed_at: string;
  /** In a correction: what these fields said before, where that changed. A correction arrives through every filter that any earlier revision matched, so it need not match yours any more. */
  previous: {
    type: string | null;
    collection: {
      /** Works in every endpoint that takes a collection. */
      id: string;
      /** Null when the collection has none, or resolved is false. */
      name: string | null;
      /** Almost always true. False: Volt could not look this collection up at that moment. Then id is Volt's internal id instead of the usual one, and name is null although the collection may have one. GET /collections/{id} with it returns both. */
      resolved: boolean;
    } | null;
    seller: string | null;
    buyer: string | null;
  } | null;
};

export type EventGap = {
  /** source_gap: Volt did not receive or record these slots. outbox_lost, unreadable_entry: recorded events were lost before they reached the log. cursor_expired: your position is older than the events kept. log_reset: your position belongs to a log that no longer exists. New reasons may be added. */
  reason: string;
  /** Where something may be missing. Gaps are sent whatever the filter. */
  marketplaces: Array<"magic_eden" | "tensor" | "opensea" | "orbis" | "phygitals" | "collector_crypt">;
  /** First slot that may be incomplete. Null when Volt does not know it. */
  from_slot: number | null;
  /** Last slot that may be incomplete. Some of its events may still arrive later. */
  to_slot: number | null;
  /** cursor_expired only: how many entries of the whole log are gone, whatever the filter. */
  missed_positions: number | null;
};

export type EventList = {
  data: Array<Event>;
  /** Where to go on. Always set. */
  next_cursor: string;
  /** True when there may be more now, also when this page is empty. False at the end: ask again later with next_cursor. */
  has_more: boolean;
  /** Gaps recorded between this page's cursor and next_cursor. */
  gaps: Array<EventGap>;
  /** Since when each marketplace is recorded. Null when it is not recorded yet. */
  coverage: Array<{
    marketplace: "magic_eden" | "tensor" | "opensea" | "orbis" | "phygitals" | "collector_crypt";
    since: string | null;
    since_slot: number | null;
  }>;
};
