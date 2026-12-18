-- The per-IP limits' counters (http/rate-limit.ts), here so every cloud
-- instance counts the same window: one row per route and address, the
-- address only as its HMAC-SHA256 under the identity-key secret (a plain hash
-- of an IPv4 address is reversed by trying them all), holding the hits of the
-- window that ends at window_end. The dispatcher's poll deletes the windows that ended, so a
-- flood from many addresses leaves nothing behind.

create table rate_limit_windows (
  route        text        not null,
  address_hash text        not null,
  window_end   timestamptz not null,
  hits         int         not null,
  primary key (route, address_hash)
);
create index rate_limit_windows_end on rate_limit_windows (window_end);
