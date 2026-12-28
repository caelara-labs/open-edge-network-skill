---
description: Look up a name.oen handle and show the payment addresses its holder has proven
argument-hint: <name.oen>
---

Resolve this name: $ARGUMENTS

1. Call `oen_name_resolve` (server `open-edge`), or GET `https://api.caelaralabs.com/v1/names/resolve?name=<name>`. It is free and needs no key.
2. If it is registered and `state` is `active`, show each network with its full address, the published endpoints and the page.
3. If `state` is anything else, say that nobody should pay an address seen under that name.
4. If it is not registered, say whether it is available and its one-time price, or why it is not available.

This only looks a name up. Do not pay or claim anything from this command.
