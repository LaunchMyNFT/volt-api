#!/bin/sh
# Volt API from the shell. Add -H "x-api-key: $VOLT_API_KEY" for the keyed limits.
BASE=https://api.volt3.io/v1
# Top collections by 24h volume
curl -s "$BASE/collections?window=24h&limit=5"
# Find a collection, then its cheapest listings (all-in prices)
ID=$(curl -s "$BASE/collections/search?q=mad%20lads" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p' | head -n 1)
curl -s "$BASE/collections/$ID/listings?limit=3"
