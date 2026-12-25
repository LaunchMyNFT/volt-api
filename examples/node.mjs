// Volt API from Node 18+ (no dependencies). VOLT_API_KEY is optional.
const BASE = "https://api.volt3.io/v1";
const headers = process.env.VOLT_API_KEY ? { "x-api-key": process.env.VOLT_API_KEY } : {};
const get = async (path) => {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE}${path}`, { headers, signal: AbortSignal.timeout(15_000) });
    // 503 with Retry-After: the data is back in a moment. Wait that many seconds, twice at most.
    const wait = Number(res.headers.get("retry-after"));
    if (res.status === 503 && wait > 0 && wait <= 60 && attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
      continue;
    }
    const body = await res.json();
    if (!res.ok) throw new Error(`${res.status} ${body.error?.code}: ${body.error?.message}`);
    return body;
  }
};

const { data: [collection] } = await get("/collections/search?q=mad%20lads");
console.log(collection.id, "floor (all-in):", collection.floor_all_in_sol, "SOL");

// Walk the cheapest listings, two pages of 10.
let cursor = null;
for (let page = 0; page < 2; page++) {
  const body = await get(`/collections/${encodeURIComponent(collection.id)}/listings?limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
  for (const l of body.data) console.log(l.mint, l.marketplace, l.all_in_sol ?? `${l.all_in_amount} ${l.currency?.symbol}`);
  if (!body.next_cursor) break;
  cursor = body.next_cursor;
}

// Recent sales of the collection
const sales = await get(`/collections/${encodeURIComponent(collection.id)}/sales?limit=5`);
for (const s of sales.data) console.log(s.block_time, s.marketplace, s.price_sol ?? `${s.price_amount} ${s.currency?.symbol}`);
