# Design documentation

Read in order. Each doc is normative unless marked otherwise.

| Doc | Question it answers |
|---|---|
| [00-overview](00-overview.md) | What problem is this, and what is out of scope? |
| [01-principles](01-principles.md) | What must never be violated? |
| [02-architecture](02-architecture.md) | How do the planes fit together? |
| [03-context-budget](03-context-budget.md) | What gets injected, and at what size? |
| [04-execution-plane](04-execution-plane.md) | How does Code Mode remove data from context? |
| [05-quality-gates](05-quality-gates.md) | How do we prove no quality regression? |
| [06-interfaces](06-interfaces.md) | What are the implementable contracts? |
| [07-adoption](07-adoption.md) | In what order do we build it? |
| [08-failure-modes](08-failure-modes.md) | How does this break? |
| [09-glossary](09-glossary.md) | What do the terms mean? |
| [10-plugin](10-plugin.md) | One plugin, two packages: runtime topology and hooks |
| [integrations/optcompact](integrations/optcompact.md) | How does the compaction scheduler plug in? |

Decisions: [adr/](adr/).
