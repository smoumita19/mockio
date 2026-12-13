// Seeded question bank. Rubric points come from skills; questions add
// specific evidence keywords. Every domain skill has 2+ questions so a
// retest can always use a fresh question for the same skill.
import type { GeneratedMeta, Role, RoundType } from '../../shared/types.js';
import { ROLE_QUESTIONS } from './questionsByRole.js';

export type SkillRef = string | [string, string[]];

export interface Question {
  id: string;
  roles: Role[];
  round: RoundType;
  prompt: string;
  skills: SkillRef[];
  difficulty: 1 | 2 | 3;
  tags?: string[]; // JD keywords that boost this question
  nudge: string; // first hint
  outline: string; // explanation shown as the last hint
  persona?: string;
  briefId?: string;
  problemId?: string;
  storyPrompt?: boolean; // suggest picking a story from the story bank
  generated?: GeneratedMeta; // set on AI-written questions (stored in the 'questions' collection)
  retired?: boolean; // removed from the bank by the user; kept so old sessions still render
}

const ALL: Role[] = ['backend', 'sde2', 'fde', 'ai'];
const ENGINEERS: Role[] = ['backend', 'sde2', 'fde'];
const BE_SDE: Role[] = ['backend', 'sde2'];

export const QUESTIONS: Question[] = [
  // ───────────── Recruiter / HR ─────────────
  {
    id: 'rec-career', roles: ALL, round: 'recruiter', difficulty: 1,
    prompt: 'Walk me through your career so far, and why you are looking at this kind of role now.',
    skills: ['career-story', ['ownership', ['built', 'owned', 'led', 'designed', 'shipped']], 'motivation-fit'],
    nudge: 'Think of it as three beats: where you started, what you do now, why this role is the next step.',
    outline: 'Under 2 minutes: your years of experience and main stack; two or three systems you personally built and what each did; your most recent, most relevant work; why this role is the logical next step. End on what you want next, not on your past.',
  },
  {
    id: 'rec-recent', roles: ALL, round: 'recruiter', difficulty: 1,
    prompt: 'Tell me about the most recent project you worked on and what your role was in it.',
    skills: ['career-story', 'ownership', ['evidence', ['users', 'shipped', 'in production']]],
    nudge: 'Name the project, your exact role, and one thing that exists because of you.',
    outline: 'Project in one sentence; your role and scope; the piece you owned end to end; current state (shipped? used by whom?) stated only as far as you can substantiate.',
    storyPrompt: true,
  },
  {
    id: 'rec-why', roles: ALL, round: 'recruiter', difficulty: 1,
    prompt: 'Why this role and this kind of company? And what would make you turn down an offer?',
    skills: ['motivation-fit', ['reflection', ['important to me', 'deal-breaker', 'value', 'priorit']]],
    nudge: 'Be specific about the role, then be honest about one or two things that matter to you.',
    outline: 'Two specific reasons tied to the role (scope, stack, customer exposure, ownership); one growth goal; one or two honest priorities (team, learning, stability) stated without sounding transactional.',
  },
  {
    id: 'rec-comp', roles: ALL, round: 'recruiter', difficulty: 2,
    prompt: 'What are your compensation expectations, what is your notice period, and do you have any location or visa constraints?',
    skills: ['comp-logistics', ['evidence', ['research', 'levels', 'market data', 'based on']]],
    nudge: 'Three short answers: a researched range, notice period and start date, location constraints.',
    outline: 'A researched total-compensation range (say what it is based on), flexibility on structure, notice period with earliest start date, location/remote/visa facts. Ask what their band is if you have not been told.',
  },
  {
    id: 'rec-comp-push', roles: ALL, round: 'recruiter', difficulty: 3,
    prompt: 'Our band for this level tops out below the number you mentioned. How would you like to proceed?',
    skills: [['comp-logistics', ['total', 'flexib', 'level', 'equity', 'bonus', 'signing']], 'motivation-fit'],
    nudge: 'You can stay interested without accepting the number. What else could move?',
    outline: 'Stay positive about the role; ask what the band is and whether the level is right; explore total compensation (bonus, equity, signing, review timing); state what you need without ultimatum.',
  },
  {
    id: 'rec-fde-customer', roles: ['fde'], round: 'recruiter', difficulty: 2,
    prompt: 'This role spends a lot of time with customers and sometimes on site. What is your experience working directly with customers or business users?',
    skills: [['motivation-fit', ['customer', 'travel', 'on site']], ['evidence', ['stakeholder', 'users', 'directly', 'limited', 'internal']], 'collaboration'],
    nudge: 'Be precise about who you have worked with directly. Honest and specific beats inflated.',
    outline: 'State exactly what direct exposure you have had (internal stakeholders, product owners, end users) and what you have not; give one concrete example of clarifying requirements with a non-engineer; say why you want more of it.',
  },
  {
    id: 'rec-next', roles: ALL, round: 'recruiter', difficulty: 1,
    prompt: 'Where do you want your work to be in two or three years, and how does this role get you there?',
    skills: ['motivation-fit', 'career-story'],
    nudge: 'Pick one direction and connect it to something concrete in this role.',
    outline: 'One direction (deeper technical ownership, customer-facing engineering, system design at scale); how this role builds it; what you will bring meanwhile.',
  },

  // ───────────── Coding (problems in coding.ts) ─────────────
  ...([
    ['code-longest-substring', BE_SDE, 2, ['sliding window', 'window', 'two pointer', 'set', 'map']],
    ['code-merge-intervals', ALL, 2, ['sort', 'sorted', 'overlap', 'merge']],
    ['code-top-k', BE_SDE, 2, ['heap', 'priority queue', 'bucket', 'frequency', 'count']],
    ['code-islands', BE_SDE, 2, ['bfs', 'dfs', 'graph', 'visited', 'flood']],
    ['code-course-schedule', ['sde2', 'backend'], 3, ['topological', 'graph', 'indegree', 'cycle', 'kahn']],
    ['code-lru', ALL, 3, ['linked list', 'hash map', 'linkedhashmap', 'doubly', 'map']],
    ['code-rate-limiter', ['fde', 'backend'], 2, ['sliding window', 'queue', 'deque', 'timestamp', 'window', 'map']],
    ['code-log-errors', ['fde'], 1, ['parse', 'split', 'map', 'count', 'malformed', 'skip']],
    ['code-two-sum', ['fresher'], 1, ['hash', 'map', 'complement', 'two pointer', 'nested loop']],
    ['code-palindrome', ['fresher'], 1, ['two pointer', 'reverse', 'left', 'right']],
    ['code-brackets', ['fresher'], 1, ['stack', 'push', 'pop', 'match']],
    ['code-first-unique', ['fresher'], 1, ['count', 'map', 'frequency', 'two pass']],
    ['code-second-largest', ['fresher'], 1, ['one pass', 'single pass', 'largest', 'sort']],
    ['code-chunk-words', ['ai'], 2, ['window', 'step', 'overlap', 'slice']],
    ['code-top-similar', ['ai'], 2, ['dot product', 'cosine', 'heap', 'sort', 'norm']],
  ] as [string, Role[], 1 | 2 | 3, string[]][]).map(([id, roles, difficulty, patternWords]) => ({
    id, roles, round: 'coding' as RoundType, difficulty, problemId: id,
    prompt: '', // filled from the coding problem
    skills: ['clarify', ['dsa-pattern', patternWords], 'dsa-correctness', 'dsa-edge-cases', 'dsa-complexity', 'testing'] as SkillRef[],
    nudge: '', outline: '',
  })),

  // ───────────── Technical: backend / SDE II ─────────────
  {
    id: 'tech-counter-race', roles: BE_SDE, round: 'technical', difficulty: 2,
    prompt: 'Two threads increment a shared counter inside a Spring singleton service, and under load the totals come out wrong. Explain why, and how you would fix it. What does each fix cost?',
    skills: [['java-concurrency', ['read-modify-write', 'count++', 'not atomic', 'atomiclong', 'longadder']], 'tradeoffs', ['reliability', ['multiple instances', 'database', 'redis']]],
    nudge: 'What does count++ actually compile down to? And is there only one instance of the service?',
    outline: 'count++ is read-modify-write, so increments interleave and get lost. Fixes: synchronized (correct, serializes callers), AtomicLong/LongAdder (lock-free; LongAdder better under heavy contention). Singleton is per JVM: with several instances you need a DB atomic update (UPDATE ... SET n = n + 1) or Redis INCR. Trade-off: correctness scope vs throughput.',
  },
  {
    id: 'tech-thread-pool', roles: BE_SDE, round: 'technical', difficulty: 3,
    prompt: 'Your service calls a slow downstream API. How would you size and configure the thread pool for those calls, and what happens when the pool is saturated?',
    skills: [['java-concurrency', ['threadpoolexecutor', 'bounded queue', 'rejection', 'i/o-bound', 'virtual thread']], ['reliability', ['backpressure', 'timeout', 'bulkhead']], 'tradeoffs'],
    nudge: 'Is the work CPU-bound or waiting on I/O? And what should happen to request number N+1?',
    outline: 'I/O-bound, so size by concurrency needed (Little\'s law: throughput × latency), not CPU cores; dedicated pool as a bulkhead; bounded queue; explicit rejection policy (fail fast / 503) instead of unbounded queueing; timeouts below the caller\'s; consider virtual threads (Java 21) but still bound downstream concurrency. Monitor active threads, queue depth, rejections.',
  },
  {
    id: 'tech-transactional', roles: BE_SDE, round: 'technical', difficulty: 2,
    prompt: 'Explain how @Transactional works in Spring, and describe two situations where it silently does not do what people expect.',
    skills: [['spring-boot', ['proxy', 'self-invocation', 'private', 'checked exception', 'rollbackfor']], ['transactions', ['propagation', 'requires_new', 'readonly']], 'tradeoffs'],
    nudge: 'Who actually starts the transaction: your method, or something wrapped around your bean?',
    outline: 'Spring wraps the bean in a proxy that opens/commits the transaction around external calls. Gotchas: self-invocation bypasses the proxy; private/final methods are not intercepted; checked exceptions do not roll back by default; propagation (REQUIRES_NEW) surprises; long transactions hold connections and locks.',
  },
  {
    id: 'tech-double-booking', roles: BE_SDE, round: 'technical', difficulty: 3,
    prompt: 'Two users try to book the last available assessment slot at the same moment, backed by PostgreSQL. Walk me through how you prevent double booking.',
    skills: [['transactions', ['select for update', 'for update', 'unique', 'optimistic', 'version', 'serializable']], 'tradeoffs', ['reliability', ['retry', 'conflict', '409']]],
    nudge: 'Under READ COMMITTED, can both transactions read "1 slot left" before either writes?',
    outline: 'Both can read the same count under READ COMMITTED. Options: SELECT ... FOR UPDATE on the slot row (simple, serializes contenders); conditional UPDATE ... WHERE remaining > 0 and check rows affected; a unique constraint on (slot_id, seat); optimistic version column with retry; SERIALIZABLE with retry on serialization failure. Return 409 to the loser. Trade-off: contention vs complexity.',
  },
  {
    id: 'tech-slow-query', roles: BE_SDE, round: 'technical', difficulty: 2,
    prompt: 'A query on a 50-million-row orders table went from 50 milliseconds to 8 seconds after a release. How do you investigate?',
    skills: [['sql-performance', ['explain analyze', 'seq scan', 'index', 'statistics', 'plan']], ['debugging', ['release', 'diff', 'what changed', 'rollback']], 'evidence'],
    nudge: 'Start with "what changed in the release", then look at what the database is actually doing.',
    outline: 'Diff the release (new query shape, ORM change, new filter, missing index migration); capture the slow query (pg_stat_statements, logs); EXPLAIN (ANALYZE, BUFFERS) to see seq scan vs index scan, row estimates vs actuals; check stale statistics, parameter types causing casts, N+1. Fix, then prove it with the plan and the latency metric.',
  },
  {
    id: 'tech-composite-index', roles: BE_SDE, round: 'technical', difficulty: 2,
    prompt: 'When would a composite index on (customer_id, created_at) help, and when would it not?',
    skills: [['sql-performance', ['leftmost', 'prefix', 'range', 'order by', 'selectivity', 'covering']], 'tradeoffs'],
    nudge: 'Think about which column the B-tree is sorted by first.',
    outline: 'Helps: WHERE customer_id = ? (optionally with created_at range) and ORDER BY created_at for one customer. Does not help: filtering only on created_at (not a leftmost prefix), very low-selectivity predicates. Costs: write amplification and storage. Covering index (INCLUDE) can avoid heap fetches.',
  },
  {
    id: 'tech-idempotent-api', roles: ENGINEERS, round: 'technical', difficulty: 2,
    prompt: 'Design the REST API for creating an order and paying for it. How do you handle a client that retries the POST after a timeout?',
    skills: [['api-design', ['idempotency key', 'idempotency-key', '201', '409', 'resource']], ['reliability', ['retry', 'duplicate']], 'tradeoffs'],
    nudge: 'The client does not know whether the first request succeeded. How can the server recognize the second one?',
    outline: 'POST /orders → 201 with Location; POST /orders/{id}/payments. Client sends an Idempotency-Key; server stores key → result (unique constraint) and replays the original response on retry. Status codes: 201, 400, 404, 409 for conflicting state. Trade-off: storage/TTL for keys vs safety.',
  },
  {
    id: 'tech-api-versioning', roles: BE_SDE, round: 'technical', difficulty: 2,
    prompt: 'How would you evolve a REST API used by external clients without breaking them?',
    skills: [['api-design', ['backward compat', 'additive', 'deprecat', 'version', 'contract']], 'tradeoffs', ['code-quality-testing', ['contract test', 'consumer']]],
    nudge: 'Which changes are safe for an old client, and which are not?',
    outline: 'Prefer additive, backward-compatible changes (new optional fields, tolerant readers); version only for breaking changes (path or header — pick one and say why); deprecation policy with timelines and usage telemetry; consumer-driven contract tests in CI.',
  },
  {
    id: 'tech-slow-dependency', roles: ENGINEERS, round: 'technical', difficulty: 2,
    prompt: 'Your service calls a payments provider that is intermittently slow. How do you keep your own service healthy?',
    skills: [['reliability', ['timeout', 'retry', 'backoff', 'circuit breaker', 'bulkhead', 'fallback']], ['api-design', ['idempoten']], 'tradeoffs'],
    nudge: 'What happens to your threads while they wait on the slow call?',
    outline: 'Timeouts on every call; retries only for idempotent operations, with exponential backoff and jitter; circuit breaker to fail fast; bulkhead (separate pool) so payments cannot starve everything else; async or queued processing where the UX allows; metrics and alerts on latency and breaker state.',
  },
  {
    id: 'tech-outbox', roles: BE_SDE, round: 'technical', difficulty: 3,
    prompt: 'When an order is created you update the database and must publish an event so notifications go out. How do you make that reliable?',
    skills: [['reliability', ['outbox', 'dual write', 'at-least-once', 'idempotent consumer', 'cdc', 'debezium']], ['transactions', ['same transaction']], 'tradeoffs'],
    nudge: 'What if the DB commit succeeds and the publish fails, or the other way round?',
    outline: 'Dual write is unsafe. Transactional outbox: write the event row in the same DB transaction; a relay (poller or CDC like Debezium) publishes it; delivery is at-least-once, so consumers dedupe by event id. Trade-off: extra latency and moving parts vs no lost events.',
  },
  {
    id: 'tech-memory-leak', roles: ENGINEERS, round: 'technical', difficulty: 2,
    prompt: 'Memory on a Spring Boot service climbs steadily until it runs out of memory every few days. How do you find the cause?',
    skills: [['debugging', ['heap dump', 'gc log', 'mat', 'histogram', 'jcmd', 'jmap']], ['java-concurrency', ['threadlocal', 'thread']], 'evidence'],
    nudge: 'Is it heap or something else? What artifact would show you which objects are piling up?',
    outline: 'Confirm heap vs non-heap from metrics; enable GC logs; take two heap dumps hours apart (or -XX:+HeapDumpOnOutOfMemoryError) and compare dominators in Eclipse MAT; usual suspects: unbounded caches/maps, ThreadLocals in pools, listeners not removed. Fix, then prove it with a flat memory graph.',
  },
  {
    id: 'tech-p99', roles: ENGINEERS, round: 'technical', difficulty: 2,
    prompt: 'After a deploy, p99 latency spiked but p50 looks fine. Walk me through how you would debug it.',
    skills: [['debugging', ['trace', 'tracing', 'gc', 'pool', 'compare', 'rollback']], ['reliability', ['timeout', 'retry']], 'evidence'],
    nudge: 'What kind of problem only hits a small fraction of requests?',
    outline: 'Tail-only regressions point to GC pauses, connection-pool waits, lock contention, a slow downstream for some requests, or cold caches. Compare before/after deploy dashboards; slice by endpoint and instance; look at traces of slow requests; check pool wait metrics and GC logs; roll back if impact is high and debug offline.',
  },
  {
    id: 'tech-autoconfig', roles: BE_SDE, round: 'technical', difficulty: 2,
    prompt: 'How does Spring Boot auto-configuration decide which beans to create, and how would you override it?',
    skills: [['spring-boot', ['conditional', 'conditionalonmissingbean', 'classpath', 'properties', 'exclude']], 'tradeoffs'],
    nudge: 'Auto-configuration classes are full of annotations that start with @Conditional…',
    outline: 'Auto-config classes are listed in AutoConfiguration.imports and guarded by @ConditionalOnClass / OnMissingBean / OnProperty. Override by defining your own bean (OnMissingBean backs off), by properties, or by excluding the auto-config. Debug with --debug / the conditions report.',
  },
  {
    id: 'tech-cluster-scheduling', roles: BE_SDE, round: 'technical', difficulty: 3,
    prompt: 'Your app schedules assessment reminders with Quartz. It now runs on three instances. How do you make sure each job runs exactly once, on time?',
    skills: [['spring-boot', ['quartz', 'jdbc job store', 'clustered', 'shedlock', 'misfire']], ['reliability', ['idempoten', 'lock', 'lease']], 'tradeoffs'],
    nudge: 'Each instance has its own in-memory scheduler right now. Where could they coordinate?',
    outline: 'Quartz clustered mode with the JDBC JobStore (row locks coordinate instances) or ShedLock for simple @Scheduled jobs. "Exactly once" is really at-least-once plus idempotent jobs (dedupe key per reminder). Configure misfire handling, monitor lag between scheduled and fired time.',
    storyPrompt: true,
  },
  {
    id: 'tech-test-strategy', roles: ['sde2', 'backend'], round: 'technical', difficulty: 2,
    prompt: 'How do you decide what to unit test and what to integration test in a Java service? Use an example from your own work.',
    skills: [['code-quality-testing', ['unit test', 'integration test', 'testcontainers', 'mock']], 'tradeoffs', 'ownership'],
    nudge: 'Where do your bugs actually come from: your logic, or the boundaries with the DB and other services?',
    outline: 'Unit-test pure logic and edge cases fast; integration-test boundaries (SQL, transactions, serialization, security config) with real dependencies via Testcontainers; few end-to-end tests for critical paths. Mock what you do not own sparingly. Illustrate with a real service.',
  },
  {
    id: 'tech-flaky-test', roles: ['sde2', 'backend'], round: 'technical', difficulty: 2,
    prompt: 'A test passes locally but fails intermittently in CI. How do you approach it?',
    skills: [['code-quality-testing', ['flaky', 'ordering', 'shared state', 'time', 'deterministic']], ['debugging', ['reproduce', 'logs', 'repeat']], 'evidence'],
    nudge: 'What is different between your machine and CI: timing, ordering, data, environment?',
    outline: 'Reproduce by repeating the test many times and with randomized order; look for shared mutable state, test-order dependency, real clocks/timeouts, async waits with sleeps, unseeded randomness, environment differences. Fix the root cause (inject clock, await conditions, isolate data); quarantine only with an owner and a date.',
  },
  {
    id: 'tech-hashmap', roles: ['sde2'], round: 'technical', difficulty: 2,
    prompt: 'Explain how a Java HashMap works internally, and why using a HashMap from multiple threads is dangerous.',
    skills: [['java-concurrency', ['concurrenthashmap', 'resize', 'not thread-safe', 'race']], ['dsa-complexity', ['o(1)', 'collision', 'bucket', 'treeif']], 'tradeoffs'],
    nudge: 'Think buckets, hashing, and what happens during a resize.',
    outline: 'Array of buckets indexed by hash; collisions chain and treeify past a threshold (O(log n) worst case per bucket); resize doubles capacity and rehashes. Unsynchronized concurrent writes can lose entries or corrupt structure; use ConcurrentHashMap (fine-grained locking/CAS) and understand compound actions still need computeIfAbsent etc.',
  },

  // ───────────── Technical: FDE ─────────────
  {
    id: 'fde-entra-sso', roles: ['fde', 'backend'], round: 'technical', difficulty: 2, tags: ['entra', 'azure', 'sso'],
    prompt: 'A customer wants users to log in to your platform with their Microsoft Entra ID. Walk me through the integration and what can go wrong.',
    skills: [['auth', ['oidc', 'authorization code', 'app registration', 'redirect uri', 'jwt', 'claims', 'tenant']], ['fde-rollout', ['test tenant', 'staging']], 'tradeoffs'],
    nudge: 'Start with the app registration, then follow one login from browser to your backend.',
    outline: 'App registration (redirect URIs, client secret or cert), OIDC authorization-code flow with PKCE, validate ID/access tokens (signature via JWKS, issuer/tenant, audience, expiry, clock skew), map groups/app roles to your RBAC. Failure points: wrong redirect URI, admin consent, multi-tenant issuer checks, group overage, secret expiry.',
    storyPrompt: true,
  },
  {
    id: 'fde-service-auth', roles: ['fde', 'backend'], round: 'technical', difficulty: 2, tags: ['azure', 'security'],
    prompt: 'Your backend needs to call a customer\'s internal API. How do you handle authentication and secrets?',
    skills: [['auth', ['client credentials', 'managed identity', 'key vault', 'rotation', 'least privilege', 'mtls']], ['sd-operations', ['monitor', 'alert', 'expiry']], 'tradeoffs'],
    nudge: 'There is no user here. What identity does your service use, and where does the secret live?',
    outline: 'OAuth client credentials (or managed identity / workload identity federation to avoid secrets); secrets in Key Vault, never in config; least-privilege scopes; rotation plan and expiry alerts; mTLS or private networking if required; log calls without logging tokens.',
  },
  {
    id: 'fde-sftp-csv', roles: ['fde', 'backend'], round: 'technical', difficulty: 2, tags: ['integration', 'etl'],
    prompt: 'You are integrating with a customer\'s legacy system that only drops a nightly CSV on an SFTP server. How would you build a reliable integration?',
    skills: [['integrations', ['schema', 'validation', 'idempoten', 'reconcil', 'partial', 'quarantine']], ['sd-operations', ['alert', 'monitor', 'missing file']], 'tradeoffs'],
    nudge: 'List what can go wrong with a file: missing, late, duplicated, malformed, half-written.',
    outline: 'Poll with a completion marker; checksum and dedupe by file name/hash; validate schema; load into staging then upsert idempotently by natural key; quarantine bad rows with a report; reconciliation counts back to the customer; alert on missing/late files; keep raw files for replay.',
  },
  {
    id: 'fde-webhooks', roles: ['fde', 'backend'], round: 'technical', difficulty: 2, tags: ['webhook', 'integration'],
    prompt: 'A customer\'s system sends you webhooks that sometimes arrive out of order and sometimes twice. How do you handle it?',
    skills: [['integrations', ['idempoten', 'dedupe', 'event id', 'ordering', 'sequence', 'signature']], ['reliability', ['at-least-once', 'retry', 'queue']], 'tradeoffs'],
    nudge: 'Assume duplicates and reordering are normal. What would you store to detect each?',
    outline: 'Verify signatures; ack fast and enqueue; dedupe by event id (unique constraint); handle ordering with per-entity version/sequence or timestamps — ignore stale updates, or fetch current state from their API; dead-letter poison events; reconcile periodically.',
  },
  {
    id: 'fde-rag-design', roles: ['fde', 'backend', 'sde2', 'ai'], round: 'technical', difficulty: 3, tags: ['ai', 'llm', 'rag', 'genai', 'openai'],
    prompt: 'A customer wants an assistant that answers questions over their internal documents. How would you design it, and how would you know it is good enough?',
    skills: [['applied-ai', ['retrieval', 'chunk', 'embedding', 'ai search', 'citation', 'eval', 'access control']], ['fde-success', ['eval set', 'accuracy', 'baseline']], 'tradeoffs'],
    nudge: 'Split it into: getting the right passages, generating a grounded answer, and measuring both.',
    outline: 'Ingest and chunk docs with metadata and ACLs; hybrid retrieval (vector + keyword, e.g. Azure AI Search) with security trimming; grounded prompt with citations and "I don\'t know"; build an eval set from real questions with expected sources; measure retrieval hit rate and answer correctness separately; human review before rollout; monitor feedback.',
    storyPrompt: true,
  },
  {
    id: 'fde-llm-quality', roles: ['fde', 'backend', 'sde2', 'ai'], round: 'technical', difficulty: 3, tags: ['ai', 'llm', 'genai', 'openai', 'agent'],
    prompt: 'Your LLM feature looked great in the demo, but users now say about one in five answers is wrong. What do you do?',
    skills: [['applied-ai', ['failure analysis', 'retrieval', 'prompt', 'eval', 'grounding', 'guardrail']], 'evidence', ['debugging', ['sample', 'categor', 'logs']]],
    nudge: 'Before changing the prompt: how would you find out what kind of wrong they are?',
    outline: 'Collect and label failing cases; categorize (retrieval missed, wrong source, hallucination, outdated data, ambiguous question); turn them into a regression eval set; fix the biggest category first (retrieval tuning, chunking, prompt grounding, refusals); measure on the eval set before and after; communicate known limits to users.',
  },
  {
    id: 'fde-env-debug', roles: ['fde'], round: 'technical', difficulty: 2, tags: ['deploy', 'on-prem', 'customer'],
    prompt: 'Your deployment works in your staging environment but fails in the customer\'s environment, and you have limited access. How do you debug it?',
    skills: [['debugging', ['logs', 'config', 'network', 'proxy', 'firewall', 'certificate', 'reproduce']], ['fde-communication', ['customer', 'update', 'it team']], 'evidence'],
    nudge: 'What usually differs in a customer environment that staging does not have?',
    outline: 'Get the exact error and logs (ask for a screen share or a log bundle); diff config and versions; check network egress, proxies, firewalls, DNS, TLS inspection/certificates, identity/permissions; reproduce with their settings; give the customer IT team precise asks; keep stakeholders updated with ETA.',
  },

  // ───────────── System design ─────────────
  {
    id: 'sd-job-scheduler', roles: BE_SDE, round: 'system_design', difficulty: 3,
    prompt: 'Design a distributed job scheduler that runs millions of scheduled jobs reliably, for example reminders and report generation.',
    skills: ['sd-requirements', ['sd-architecture', ['scheduler', 'worker', 'queue']], ['sd-data-model', ['next_run', 'status', 'index']], ['sd-failure-modes', ['lease', 'heartbeat', 'retry', 'idempoten']], 'sd-scaling', 'tradeoffs'],
    nudge: 'Separate "deciding what is due" from "running it". What happens between those two?',
    outline: 'Requirements (jobs/day, precision, at-least-once). Jobs table with next_run_at index, partitioned; scheduler polls due jobs with SKIP LOCKED or partitions per scheduler; enqueue to a queue; workers take leases with heartbeats; retries with backoff and dead-letter; idempotent job handlers. Scale by partitioning the time index and adding workers; observe lag (now − next_run_at).',
    storyPrompt: true,
  },
  {
    id: 'sd-notifications', roles: ENGINEERS, round: 'system_design', difficulty: 2,
    prompt: 'Design a notification service that sends email, SMS and push notifications, for example assessment reminders for thousands of candidates.',
    skills: ['sd-requirements', ['sd-architecture', ['queue', 'provider', 'template', 'worker']], ['sd-data-model', ['preference', 'status', 'table']], ['sd-failure-modes', ['retry', 'duplicate', 'provider down']], ['sd-operations', ['delivery rate', 'bounce', 'alert']], 'tradeoffs'],
    nudge: 'Start from who triggers a notification and what has to be true before it is sent.',
    outline: 'API/event intake → validate, check user preferences/quiet hours → queue per channel → workers call providers (with failover) → record status per message. Idempotency key per notification; retries with backoff; rate limits per provider; templates and localization; metrics: delivery/bounce rates, queue lag.',
  },
  {
    id: 'sd-rate-limiter', roles: BE_SDE, round: 'system_design', difficulty: 2,
    prompt: 'Design a rate limiter for a public API that runs on many instances.',
    skills: ['sd-requirements', ['sd-architecture', ['redis', 'gateway', 'token bucket', 'sliding window']], ['sd-scaling', ['redis', 'shard', 'local', 'hot']], ['sd-failure-modes', ['redis down', 'fail open', 'fail closed']], 'tradeoffs'],
    nudge: 'Which algorithm, and where does the counter live when there are many instances?',
    outline: 'Requirements (per key limits, burst, accuracy). Token bucket or sliding-window counter; state in Redis with atomic Lua/INCR+EXPIRE; enforce at the gateway; return 429 with Retry-After. Fail open vs closed when Redis is down; local pre-limits to reduce Redis load; shard by key.',
  },
  {
    id: 'sd-habit-tracker', roles: ['sde2', 'backend'], round: 'system_design', difficulty: 2,
    prompt: 'Design the backend for a goal and habit tracking app for one million users with daily check-ins and streaks.',
    skills: ['sd-requirements', ['sd-data-model', ['checkin', 'streak', 'user_id', 'date', 'index']], ['sd-scaling', ['partition', 'cache', 'read', 'write']], 'sd-architecture', 'tradeoffs'],
    nudge: 'What is the hottest read and the hottest write in this product?',
    outline: 'Requirements: check-in writes spiking around local morning/evening, streak reads on every app open, time zones. Data: check_ins(user_id, habit_id, local_date) unique; streak denormalized and updated on write vs computed. Cache per-user dashboard; partition by user_id; async jobs for reminders/summaries; consistency of streaks across time zones.',
    storyPrompt: true,
  },
  {
    id: 'sd-ai-assistant-eu', roles: ['fde'], round: 'system_design', difficulty: 3, tags: ['ai', 'azure', 'llm', 'rag'],
    prompt: 'Design and deploy an AI document assistant for a customer with strict EU data-residency requirements.',
    skills: [['sd-requirements', ['residency', 'eu', 'compliance', 'users']], ['sd-architecture', ['ai search', 'openai', 'app service', 'private endpoint', 'region']], ['applied-ai', ['retrieval', 'eval', 'citation']], ['sd-operations', ['monitor', 'cost', 'logging', 'pii']], 'tradeoffs'],
    nudge: 'List where every piece of customer data is stored or processed, then pick regions.',
    outline: 'Requirements: users, document volume, residency, access control. All components in EU regions (Azure OpenAI EU deployment, AI Search, storage, App Service) with private endpoints; no training on customer data; ACL-aware retrieval; logging without PII; evaluation set; cost and quota monitoring; rollout with a pilot group.',
    storyPrompt: true,
  },
  {
    id: 'sd-crm-sync', roles: ['fde'], round: 'system_design', difficulty: 3, tags: ['integration', 'crm', 'salesforce'],
    prompt: 'A customer wants their CRM and your platform to stay in sync in near real time, in both directions. Design it.',
    skills: [['sd-architecture', ['webhook', 'queue', 'connector', 'polling', 'cdc']], ['integrations', ['conflict', 'idempoten', 'mapping', 'reconcil']], ['sd-failure-modes', ['loop', 'echo', 'duplicate', 'retry']], ['sd-operations', ['monitor', 'lag', 'alert']], 'tradeoffs'],
    nudge: 'Two-way sync has a classic trap: an update bouncing back and forth forever. How do you stop it?',
    outline: 'Change capture on both sides (webhooks/CDC, polling fallback); queue; mapping layer with external ids; conflict policy (field ownership or last-writer-wins with version); echo suppression via origin tags; idempotent upserts; nightly reconciliation; sync-lag and error dashboards; rate limits of the CRM API.',
  },

  // ───────────── Project / hiring manager ─────────────
  {
    id: 'proj-owned-feature', roles: ALL, round: 'project', difficulty: 2,
    prompt: 'Tell me about a feature or service you owned end to end. What exactly did you own, and what was the hardest technical decision?',
    skills: ['ownership', ['decisions', ['chose', 'considered', 'option', 'instead']], 'tradeoffs', 'evidence'],
    nudge: 'Pick one decision and walk through the options you considered.',
    outline: 'Context in one sentence; your scope (only what you truly owned); one decision with options considered, criteria, and the choice; the trade-off you accepted; what you can substantiate about the outcome (or say what you did not measure).',
    storyPrompt: true,
  },
  {
    id: 'proj-ai-feature', roles: ALL, round: 'project', difficulty: 2, tags: ['ai', 'llm', 'rag'],
    prompt: 'Walk me through an AI or LLM feature you built. How did you decide on the architecture, and how did you know it was working?',
    skills: ['ownership', ['decisions', ['model', 'retrieval', 'prompt', 'api', 'hosting']], ['evidence', ['eval', 'tested', 'feedback']], 'tradeoffs'],
    nudge: 'Separate "why this architecture" from "how I judged quality".',
    outline: 'Problem and users; your part; architecture choices (model, retrieval, serving, hosting) and why vs alternatives; how quality was judged (test questions, user feedback) and what you did not get to measure; what you would change.',
    storyPrompt: true,
  },
  {
    id: 'proj-auth-roles', roles: ENGINEERS, round: 'project', difficulty: 2, tags: ['auth', 'security', 'sso'],
    prompt: 'How did you implement login and role-based access in a system you worked on, and what did you get wrong the first time?',
    skills: ['ownership', ['decisions', ['roles', 'claims', 'groups', 'rbac']], ['auth', ['token', 'claims', 'roles']], 'reflection'],
    nudge: 'Explain how a role from the identity provider becomes a permission check in your code.',
    outline: 'Your scope; how tokens were validated and how identity-provider roles or groups mapped to app permissions; where checks were enforced (endpoint vs service layer); one thing that broke or had to change, and what you learned.',
    storyPrompt: true,
  },
  {
    id: 'proj-slipped', roles: ALL, round: 'project', difficulty: 2,
    prompt: 'Tell me about a project that slipped or changed scope. How did you manage delivery?',
    skills: [['delivery', ['scope', 'cut', 'mvp', 'stakeholder']], 'ownership', ['collaboration', ['communicat', 'update']], 'reflection'],
    nudge: 'When did you notice it was slipping, and what did you do the same week?',
    outline: 'What slipped and why; when you noticed; options you put on the table (cut scope, add time, phase); what you recommended and to whom; the result; what you do earlier now.',
    storyPrompt: true,
  },
  {
    id: 'proj-reverse-decision', roles: ALL, round: 'project', difficulty: 3,
    prompt: 'What is a technical decision you made that you would reverse today?',
    skills: ['decisions', 'tradeoffs', 'reflection', 'ownership'],
    nudge: 'It is fine if the decision was reasonable at the time. What changed?',
    outline: 'The decision and the context that made it reasonable; what you learned or what changed; what you would do now and the cost of changing it; how this changed your decision process.',
    storyPrompt: true,
  },
  {
    id: 'proj-side-project', roles: ALL, round: 'project', difficulty: 2,
    prompt: 'Tell me about a side project you built. Why did you build it, and what did it teach you?',
    skills: [['decisions', ['design', 'chose', 'lease', 'queue']], 'tradeoffs', ['evidence', ['tested', 'benchmark', 'load test']], 'reflection'],
    nudge: 'What question were you trying to answer by building it?',
    outline: 'Motivation; the core design choices (scheduling, leasing, retries); how you tested it (be precise about what was actually measured); the most surprising lesson; how it changed how you think about production systems.',
    storyPrompt: true,
  },
  {
    id: 'proj-increments', roles: ALL, round: 'project', difficulty: 2,
    prompt: 'How do you break a large feature into deliverable increments? Use a real example.',
    skills: [['delivery', ['increment', 'phase', 'mvp', 'milestone']], 'ownership', 'tradeoffs'],
    nudge: 'What was the smallest thing that delivered value or reduced risk first?',
    outline: 'The feature; the first slice and why (value or risk reduction); what was deferred; how you sequenced and communicated; what feedback from early slices changed.',
    storyPrompt: true,
  },

  // ───────────── Behavioral / final ─────────────
  ...([
    ['beh-disagree', 'Tell me about a time you disagreed with a teammate or your lead on a technical approach.', 'conflict'],
    ['beh-difficult', 'Tell me about a time you had to work closely with someone you found difficult.', 'conflict'],
    ['beh-feedback-received', 'Tell me about critical feedback you received, and what you changed because of it.', 'feedback'],
    ['beh-feedback-given', 'Tell me about a time you had to give difficult feedback to a peer.', 'feedback'],
    ['beh-prod-mistake', 'Tell me about a mistake of yours that reached production.', 'mistakes'],
    ['beh-wrong-estimate', 'Tell me about a time your estimate or a key assumption turned out to be wrong.', 'mistakes'],
    ['beh-lead-no-authority', 'Tell me about a time you led something without formal authority.', 'leadership'],
    ['beh-mentor', 'Tell me about a time you helped someone else grow, or raised the bar for your team.', 'leadership'],
    ['beh-nontech-stakeholder', 'Tell me about working with a non-technical stakeholder to turn a vague request into something buildable.', 'collaboration'],
    ['beh-cross-team', 'Tell me about a cross-team dependency that blocked you. What did you do?', 'collaboration'],
  ] as [string, string, string][]).map(([id, prompt, skill]) => ({
    id, prompt, roles: ALL, round: 'behavioral' as RoundType, difficulty: 2 as const, storyPrompt: true,
    skills: ['star', skill, 'ownership', ['evidence', ['result', 'outcome', 'after that']], 'reflection'] as SkillRef[],
    nudge: 'Pick one specific situation. One sentence of context, then what you did.',
    outline: 'STAR in under 2.5 minutes: brief situation; your responsibility; 2–3 actions in the first person; the result you can substantiate; what you learned or would do differently.',
  })),
  ...ROLE_QUESTIONS,
];

// ───────────── Customer simulation (FDE) ─────────────
export interface Brief {
  id: string;
  title: string;
  text: string;
  personas: { eng: string; sponsor: string };
  notes: string[];
}

export const BRIEFS: Brief[] = [
  {
    id: 'brief-dispatch',
    title: 'Regional logistics company (fictional)',
    text: '"We want to use AI to make our dispatch team faster." — VP Operations\n\nWhat you know: ~40 dispatchers assign drivers to delivery jobs across three regions. They use a 15-year-old .NET dispatch app backed by SQL Server plus spreadsheets. Leadership wants results this quarter.',
    personas: { eng: 'Dana (Head of Engineering)', sponsor: 'Sam (VP Operations, sponsor)' },
    notes: ['"Faster" is undefined.', 'Data quality unknown.', 'Engineering team is small and protective of the legacy app.'],
  },
  {
    id: 'brief-clinic',
    title: 'Group of outpatient clinics (fictional)',
    text: '"We need a portal so patients stop calling us all day." — COO\n\nWhat you know: 12 clinics, front-desk staff spend most of the morning on phones (rescheduling, test results questions, directions). Scheduling runs on a vendor EHR with a limited API. Patient data is sensitive.',
    personas: { eng: 'Ari (IT Lead)', sponsor: 'Jordan (COO, sponsor)' },
    notes: ['Unclear which call types dominate.', 'EHR API limits unknown.', 'Compliance review required for anything touching patient data.'],
  },
  {
    id: 'brief-retail',
    title: 'Mid-size retail chain (fictional)',
    text: '"Our data is a mess. We want dashboards, and maybe AI to tell us what to stock." — CFO\n\nWhat you know: 80 stores, POS data in one system, inventory in another, supplier data in emailed spreadsheets. Two data analysts, no data engineers.',
    personas: { eng: 'Robin (Data & IT Manager)', sponsor: 'Casey (CFO, sponsor)' },
    notes: ['"Dashboards" and "AI" may be different problems.', 'No single source of truth for products.', 'Small internal team to own it afterwards.'],
  },
];

for (const b of BRIEFS) {
  const short = b.id.replace('brief-', '');
  QUESTIONS.push(
    {
      id: `cust-${short}-discovery`, roles: ['fde'], round: 'customer', difficulty: 2, briefId: b.id, persona: b.personas.sponsor,
      prompt: `Thanks for coming in. You have read our brief. Where would you start?`,
      skills: ['fde-discovery', ['collaboration', ['shadow', 'sit with', 'interview', 'workshop']], ['clarify', ['what do you mean', 'clarify', 'assum']]],
      nudge: 'The brief is a solution, not a problem. What do you need to learn before proposing anything?',
      outline: 'Do not propose a solution yet. Ask about users and their current workflow, where time is actually lost, what "success" means to the sponsor, data and system access, constraints (compliance, team capacity, timeline). Propose a short discovery: shadow users, pull data, agree a problem statement.',
    },
    {
      id: `cust-${short}-success`, roles: ['fde'], round: 'customer', difficulty: 2, briefId: b.id, persona: b.personas.sponsor,
      prompt: `Fine, but how will we actually know this worked? I need to show something to the board.`,
      skills: ['fde-success', ['evidence', ['baseline', 'measure', 'today']], 'fde-communication'],
      nudge: 'One business metric, its baseline today, and a realistic target in a time frame.',
      outline: 'Pick one primary business metric tied to the pain (e.g. time per task, calls per day, stock-outs), measure the baseline first, set a realistic target and date, add an adoption metric and a guardrail metric (quality/safety), agree how and when it is reported.',
    },
    {
      id: `cust-${short}-rollout`, roles: ['fde'], round: 'customer', difficulty: 3, briefId: b.id, persona: b.personas.eng,
      prompt: `I am responsible for keeping our systems running. How would you roll this out without disrupting operations?`,
      skills: ['fde-rollout', ['integrations', ['read-only', 'api', 'access', 'data']], ['sd-operations', ['monitor', 'rollback', 'support']], 'tradeoffs'],
      nudge: 'How can the first version run alongside today\'s process instead of replacing it?',
      outline: 'Pilot with one team/site; start read-only or in shadow mode alongside the current process; feature flags and a clear rollback; least-privilege access to their systems; monitoring and support plan; success gate before expanding; train users; hand over ownership to their team.',
    },
    {
      id: `cust-${short}-tradeoff`, roles: ['fde'], round: 'customer', difficulty: 3, briefId: b.id, persona: `${b.personas.eng} and ${b.personas.sponsor}`,
      prompt: `We disagree. Engineering wants six months to do this properly; the business wants something live in four weeks. What do you recommend? Explain it to both of us.`,
      skills: [['fde-communication', ['for engineering', 'for the business', 'both']], 'tradeoffs', ['delivery', ['phase', 'scope', 'mvp', 'four weeks']]],
      nudge: 'Is there a version that is live in four weeks and does not create the risk engineering is worried about?',
      outline: 'Acknowledge both concerns; recommend a phased plan: a narrow 4-week pilot (limited scope, low-risk integration, measurable) plus a longer track for the durable version; say explicitly what is NOT in the pilot; explain to engineering in risk/design terms and to the sponsor in outcome/time/cost terms; agree a decision gate.',
    },
  );
}

export const QUESTION_MAP: Record<string, Question> = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]));
