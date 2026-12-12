-- Counts only. Compare legacy values before the migration as well as the
-- validation flags after it. Keep these checks in sync with 20261212030000.
select count(*)::integer as trips,
  count(*) filter (where name = '' or
    name <> btrim(name, E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF'))::integer as invalid_names,
  count(*) filter (where currency not in ('USD', 'CAD', 'EUR', 'GBP', 'AUD', 'MXN', 'NGN'))::integer as invalid_currencies,
  count(*) filter (where destination is not null and (
    char_length(destination) not between 1 and 120 or
    destination <> btrim(destination, E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF')) )::integer as invalid_destinations,
  (select count(*)::integer from pg_catalog.pg_constraint
   where conrelid = 'public.trips'::regclass and not convalidated
     and conname in ('trips_name_trimmed', 'trips_supported_currency', 'trips_destination_valid')) as unvalidated
from public.trips;
