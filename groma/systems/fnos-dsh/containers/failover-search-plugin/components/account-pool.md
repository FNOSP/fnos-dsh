---
type: C4 Component
title: host
status: stable
groma:
  id: account-pool
  parent: failover-search-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/account-pool.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/date.ts
      symbol: parsePublishedAt
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/events.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/failover-provider.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/fetch-failover-provider.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/fetch-platforms.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/constants.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/http.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/mask.ts
      symbol: maskApiKey
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/official-fallback.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/session-toggle.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/tavily-provider.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/tinyfish-provider.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/usage-fingerprint.ts
      symbol: usageFingerprint
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/usage-store.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/web-error.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/src/host/web-selection.ts
---
