# Lobbying pages for the featured bills

Fetched from lda.gov by `scripts/seed-lobbying.mts` on the US host and copied into the image cache, so the featured bills open their money tab without waiting on lda.gov. Refresh with:

```sh
fly ssh console -C "sh -c 'CACHE_DIR=/tmp/seed node dist/scripts/seed-lobbying.mjs'"
```
