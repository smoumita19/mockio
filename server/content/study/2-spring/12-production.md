---
technology: Spring and Spring Boot
topic: Performance and production troubleshooting
checked: 2026-12-15
---
# An endpoint suddenly became slow in production. How do you find the cause?
id: slow-endpoint
subtopic: Troubleshooting
difficulty: 3
levels: mid, senior
type: scenario
keywords: p99, trace, metrics, recent change, thread dump, database, connection pool, gc, rollback, explain
sources: [Spring Boot: Observability](https://docs.spring.io/spring-boot/reference/actuator/observability.html) | [PostgreSQL: Using EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html)
check: Observability | EXPLAIN ANALYZE

## Answer
First I ask since when it is slow, for which users and endpoints, and what changed at that time. If a release fits, I roll it back first and search later. Then I open a trace of one slow request and see where the time goes.

The trace tells me what to check next. If it is a query, I run `EXPLAIN ANALYZE`. If it is waiting for a connection or a thread, I check the pools and take a thread dump. If everything is slow, I look at the CPU and garbage collection. I fix one thing and check the same graph again.

I never look only at the average. In a typical case it looks normal while the slowest 1% goes from 200 ms to 4 seconds, and the trace shows that only customers with many orders are affected. The table has grown, the database no longer uses the index, and a fitting index solves it. I also do not restart everything at once, because then the evidence is gone.

## Simple
Ask what changed, look where the time goes, fix one thing, and check that it helped. Do not guess.

## Example
The p99 rises from 200 ms to 4 s, but the average hardly changes. Traces show that only customers with many orders are affected. After the table grew, the database stopped using the index. A matching index solves it, and the release had nothing to do with it.

## Mistakes
- Looking only at the average. It hides the slow requests.
- Restarting everything at once. The symptom may go away, along with all the evidence. Take a thread dump first.

## Follow-ups
### What do you look for in a thread dump?
Many threads at the same line. Waiting in `HikariPool.getConnection` means that connections run out. Waiting in a socket read means a slow remote service. I take three dumps a few seconds apart to see what is not moving.
### What do you do after the incident?
I write down the timeline and the cause without blaming anyone, add an alert that would have shown it earlier, and turn the missing protection into a task with an owner.

# How do you size and troubleshoot the HikariCP connection pool?
id: hikari-pool
subtopic: Database
difficulty: 3
levels: mid, senior
type: scenario
keywords: maximumPoolSize, small, timeout, leak, long transaction, instances, max_connections, pending, cores
sources: [HikariCP: About pool sizing](https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing) | [HikariCP README](https://github.com/brettwooldridge/HikariCP)
check: connections = ((core_count * 2) + effective_spindle_count) | leakDetectionThreshold

## Answer
A connection pool should be small, because the database can work on only a few queries at once and more connections mostly mean more waiting. HikariCP suggests about cores × 2 plus the number of disks of the database server, and the default of 10 per instance is often enough.

There is a simple calculation: requests per second × the time that each one holds a connection. 200 requests at 20 ms need 4 connections. If somebody puts a 500 ms remote call inside the transaction, the same traffic suddenly needs 100.

When the log says "Connection is not available", the pool is therefore usually not too small. Somebody is holding connections too long. I look for slow queries and long transactions first, move remote calls out of the transaction, and only then think about a bigger pool. I also multiply by the number of instances, because 20 instances with a pool of 100 would open 2,000 connections, which the database usually cannot handle.

## Simple
Ten cooks in a small kitchen work well. A hundred cooks only get in each other's way.

## Internals
The connections needed are roughly requests per second × the time each one holds a connection. 200 requests per second at 20 ms need 4 connections. If a remote call inside the transaction makes it 500 ms, the same traffic needs 100.

## Example
The log says "Connection is not available, request timed out after 30000ms". The metrics show 10 active and 50 waiting. The cause is an HTTP call inside `@Transactional`. Moving it outside fixes the problem with the same pool size.

## Code
```yaml
spring.datasource.hikari:
  maximum-pool-size: 10
  connection-timeout: 2000          # fail fast instead of waiting 30 s
  leak-detection-threshold: 20000   # log who holds a connection for too long
  max-lifetime: 1740000             # shorter than the limit of the database or firewall
```

## Mistakes
- Setting the pool to 100 "to be safe". With 20 instances, that is 2,000 connections.
- Setting the pool to the same number as the web server threads.

## Follow-ups
### What changes with virtual threads?
There is no longer a thread limit in front of the pool, so thousands of requests may wait for connections. The short timeout matters more, and a limit on concurrent requests may be needed.
### What is PgBouncer for?
It is a proxy that shares few PostgreSQL connections between many clients. It helps when there are many instances or functions that each need their own pool.

# How do you protect a service from a slow or failing dependency?
id: resilience
subtopic: Resilience
difficulty: 3
levels: senior
type: scenario
keywords: timeout, circuit breaker, retry, backoff, jitter, bulkhead, fallback, idempotent, cascade
sources: [Resilience4j: CircuitBreaker](https://resilience4j.readme.io/docs/circuitbreaker) | [AWS Builders' Library: Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
check: sliding window | jitter

## Answer
The most important thing is a timeout on every remote call, because without one a single slow service can block all my threads. Then I add a circuit breaker, which stops calling after many failures and tries carefully again after a while. I also limit how many calls can go to one service at the same time.

Suppose the recommendation service suddenly needs 30 seconds. Without a timeout, all my threads wait for it, and the checkout is down too, although it does not need recommendations. With a timeout of 300 ms and an empty list as plan B, nobody notices. What the user sees in such a case is a decision that I make together with the business.

Retries need care, because they can do harm. I retry only errors that may go away, only if it is safe to repeat the call, and only in one place. If three layers each try three times, one click becomes 27 calls to a service that already has problems. A small random pause keeps all clients from coming back in the same second.

## Simple
Do not wait forever. If the other service is down, stop calling it for a while, and have a plan B for the user.

## Example
The recommendation service takes 30 seconds to answer. Without limits, all web threads wait for it, and the checkout fails too, although it does not need recommendations. With a 300 ms timeout and a fallback to an empty list, nobody notices.

## Internals
A circuit breaker has three states. Closed lets calls through and counts failures. Open rejects calls at once. Half-open lets a few calls through to test whether the dependency has recovered.

## Cons
- More settings to choose and test.
- Fallbacks are rarely used, so they may fail when they are needed. I test them on purpose.

## Mistakes
- Retrying in three layers. With three attempts each, one request can become 27 calls to a service that is already in trouble.
- Choosing a timeout longer than the caller's own timeout.

## Follow-ups
### How do you choose the timeout?
From the measured p99 of the dependency plus a margin, and within the total time budget of my own endpoint.
### Why add randomness to the pauses?
Otherwise all clients retry at the same moment and overload the service again as it recovers.

# How do you deploy a Spring Boot service without losing requests?
id: graceful-shutdown
subtopic: Deployment
levels: mid, senior
type: scenario
keywords: graceful, readiness, liveness, SIGTERM, rolling, preStop, backward compatible, migration, probe
sources: [Spring Boot: Graceful shutdown](https://docs.spring.io/spring-boot/reference/web/graceful-shutdown.html) | [Spring Boot Actuator: Kubernetes probes](https://docs.spring.io/spring-boot/reference/actuator/endpoints.html) | [Spring Boot 3.4 Release Notes](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.4-Release-Notes) | [Kubernetes: Pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/)
check: grace period | liveness | preStop | is now enabled by default

## Answer
I replace the instances one by one, which is called a rolling update. A new pod gets traffic only when its readiness check is OK. The old pod gets a stop signal, finishes the requests that are running, and then stops. Kubernetes needs a moment to stop sending traffic to it, so I add a short wait before the shutdown, called `preStop`.

For a while the old and the new version run together, so database and API changes must work with both. If I rename a column in one step, the old version breaks. I do it in several releases instead: add the new column, write to both, copy the old data, read from the new one, and drop the old one at the end.

The health checks need care as well. Readiness decides whether the pod gets traffic, while liveness restarts it. I do not check the database in liveness, because one short database problem would then restart all pods at once.

## Simple
A shop that closes locks the door for new customers, but it still serves the people who are inside.

## Internals
Graceful shutdown is on by default since Spring Boot 3.4. Before that, it needs `server.shutdown=graceful`. The waiting time is `spring.lifecycle.timeout-per-shutdown-phase`, 30 seconds by default. Kubernetes' `terminationGracePeriodSeconds` must be longer than `preStop` and this time together.

## Example
To rename a column, I need several releases: add the new column and write both, copy the old data, read from the new column, and finally drop the old one. Each step works with the version before it.

## Mistakes
- Checking the database in the liveness probe. If the database has a short problem, Kubernetes restarts every pod and makes it worse.
- Starting Java through a shell script without `exec`. The shell receives SIGTERM, and Java is killed later.

## Follow-ups
### What is the difference between liveness and readiness?
A failed liveness probe restarts the container. A failed readiness probe only stops new traffic to it.
### How do you run database migrations with several instances?
Flyway and Liquibase take a lock, so only one instance migrates. Long migrations run as a separate job before the rollout, so that they do not block the start.

# Which metrics and endpoints do you use to monitor a Spring Boot service?
id: actuator-observability
subtopic: Observability
levels: mid, senior
keywords: actuator, micrometer, prometheus, percentiles, traces, logs, correlation, alert, cardinality, error rate
sources: [Spring Boot Actuator: Endpoints](https://docs.spring.io/spring-boot/reference/actuator/endpoints.html) | [Spring Boot Actuator: Metrics](https://docs.spring.io/spring-boot/reference/actuator/metrics.html) | [Google SRE book: Monitoring distributed systems](https://sre.google/sre-book/monitoring-distributed-systems/)
check: Micrometer | The four golden signals of monitoring are latency, traffic, errors, and saturation

## Answer
Actuator and Micrometer give me numbers about HTTP requests, the JVM, the connection pool and the caches, which we usually send to Prometheus. For each service I watch four things: how slow it is, how much traffic it gets, how many errors it has, and how full it is.

Metrics tell me that something is wrong, traces show where one request spends its time, and the logs explain why. The trace ID in the logs connects them. I set alerts on what users notice, such as errors and slow responses, and look at the slowest 1% of requests, because the average hides them. Business numbers are often the most useful. "Orders per minute went to zero" finds a broken button that no technical graph shows.

Two mistakes are expensive. If I use the user ID as a label on a metric, every user creates a new series and Prometheus runs out of memory, so such details belong in logs or traces. And I do not open all actuator endpoints, because `heapdump` and `env` can contain secrets.

## Simple
Metrics tell you that something is wrong. Traces tell you where. Logs tell you why.

## Example
Business metrics are often the most useful. "Orders per minute dropped to zero" finds a problem that all technical graphs miss, for example when a button no longer works.

## Mistakes
- Using a user ID or a full URL as a metric tag. Every value creates a new time series, and the monitoring system runs out of memory. Such details belong in traces or logs.
- Exposing all actuator endpoints publicly. `heapdump` and `env` can contain secrets. I expose only what is needed, on a separate port.
- Computing the average of percentiles from several instances. The result has no meaning. Use histograms.

## Follow-ups
### What is the difference between metrics, logs and traces?
Metrics show that something is wrong, traces show where, and logs show why.
### What is an SLO?
A measurable goal, such as "99.9% of requests succeed within 500 ms over 30 days". The allowed failures are the error budget. When it is used up, stability comes before new features.

# How do you use caching in a Spring Boot service, and what can go wrong?
id: spring-caching
subtopic: Caching
levels: mid, senior
keywords: Cacheable, CacheEvict, ttl, stale, stampede, key, redis, caffeine, invalidation, hit rate
sources: [Spring Framework: Declarative annotation-based caching](https://docs.spring.io/spring-framework/reference/integration/cache/annotations.html) | [Spring Boot: Caching](https://docs.spring.io/spring-boot/reference/io/caching.html)
check: @CacheEvict | Caffeine

## Answer
I put `@Cacheable` on a method that is called often, is slow, and returns data that rarely changes. I always set a time limit and a maximum size. Caffeine keeps the cache in memory, which is very fast, but each instance has its own copy. Redis is shared by all instances, at the cost of a network call for each read.

The worst bug is a wrong key. If a method returns the price for the logged-in customer but the key is only the product ID, the first customer's discount is shown to everybody. Everything that changes the result must therefore be in the key.

When a popular entry expires, hundreds of requests may load it at the same moment. `@Cacheable(sync = true)` lets only one thread per instance load it, if the cache supports that. Before I add a cache, I check whether the query only needs an index, and afterwards I look at the hit rate to see whether the cache really helps.

## Simple
Write down an answer that was hard to find, so you do not search again. But put a date on the note, or you will trust old answers.

## Code
```java
@Cacheable(cacheNames = "products", key = "#id", sync = true)   // sync: only one thread loads it
public ProductView find(Long id) { /* ... */ }

@CacheEvict(cacheNames = "products", key = "#product.id")
public void update(Product product) { /* ... */ }
```

## Example
A method returns prices for the logged-in customer, but the key contains only the product ID. The first customer's discount is then shown to everybody. Everything that influences the result must be part of the key.

## Mistakes
- Adding a cache to hide a slow query that only needs an index.
- Forgetting that Spring Boot uses a simple map with no size or time limit when no cache library is present.
- Changing an object that came from a local cache. All later callers see the change.

## Follow-ups
### What is a cache stampede?
A popular entry expires, and hundreds of requests load it at the same time. Loading it in one thread, refreshing it before it expires, or spreading the expiry times prevents that.
### Should the service work if Redis is down?
Yes, if the database can carry the load. A `CacheErrorHandler` can log the error and continue to the database. If the database cannot handle it, the cache is a critical dependency and must be run that way.
