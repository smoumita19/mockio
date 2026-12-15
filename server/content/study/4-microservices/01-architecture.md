---
technology: Microservices and Kafka
topic: Microservices design
checked: 2026-12-15
---

# When would you choose microservices, and when a monolith?
id: monolith-vs-microservices
subtopic: Architecture
difficulty: 2
levels: mid, senior
type: comparison
keywords: team, independent deployment, boundary, complexity, network, modular monolith, scaling, data ownership, operations
sources: [Martin Fowler: MonolithFirst](https://martinfowler.com/bliki/MonolithFirst.html) | [Microservices.io: Microservice architecture](https://microservices.io/patterns/microservices.html)
check: you shouldn't start a new project with microservices | independently deployable

## Answer
For a new product with a small team I start with a monolith: one application and one database, with clear modules inside. It is easy to run, to test and to change, because a call between modules is a normal method call and one transaction covers everything. At the beginning we do not know the right borders yet, and moving code between modules is much cheaper than moving it between services.

Microservices mostly solve a problem of teams. When many teams work on one application, they wait for each other at every release, while with services each team can deploy its own part when it wants. Other good reasons are a part that needs far more power than the rest, or a part that must keep running when others fail.

The price is high. Each call goes over the network and can be slow or fail, there is no common transaction, and I need tracing, monitoring, automatic deployment and good API versions. If two services must always be released together, or share the same tables, I have the disadvantages of both worlds. People call that a distributed monolith.

To split an old system, I take out one part at a time, starting with one that has a clear border and changes often. The old and the new version run side by side until the part is moved, which is called the strangler pattern.

## Simple
One kitchen with one team is quick and simple. Many kitchens make sense when there are so many cooks that they block each other, but then you need waiters who carry things between them.

## Mistakes
- Choosing microservices only because big companies use them.
- Splitting by technical layer, such as one service for the database access. Each feature then changes all services.

## Follow-ups
### How do you find good borders?
I look at the business areas, such as orders, payments and shipping. A good border is one where most changes stay inside one service.
### What is a modular monolith?
One application with strict modules that talk only through clear interfaces. It keeps the simple operation, and a module can become a service later.

# How do you handle a transaction that goes over several services?
id: saga
subtopic: Data consistency
difficulty: 3
levels: mid, senior
type: scenario
keywords: saga, compensating, orchestration, choreography, local transaction, two-phase commit, eventual consistency, idempotent, outbox
sources: [Microservices.io: Saga](https://microservices.io/patterns/data/saga.html)
check: coordinated sequence of local transactions | compensating transactions that explicitly undo changes

## Answer
A normal transaction does not work over several databases. Two-phase commit exists, but all services must wait for each other, and one that is down blocks the others. I use a saga instead, in which each service does its own step in its own local transaction. If a later step fails, the earlier steps are undone by new actions, called compensations.

For example, the order service creates an order as "pending", and the payment service takes the money. Then the stock service tries to reserve the product, but there is none left, so the payment is refunded and the order becomes "cancelled". This is not a rollback. The payment was real for a short time, and the customer may see both bookings.

There are two ways to control a saga. In choreography, each service reacts to the events of the others, which is simple with three steps but hard to follow with more. In orchestration, one service controls the process and tells the others what to do. I prefer that for important processes, because I can see in one place where each order is.

In both cases every step must be safe to repeat, because messages can arrive twice, and I use the outbox pattern to send events reliably. Before all that, I ask whether the steps really need to be in different services, because the best distributed transaction is one that I avoid.

## Simple
You book a flight, a hotel and a car. The car is not available. Nobody can turn back time, so you cancel the hotel and the flight, one after the other.

## Mistakes
- Forgetting that a compensation can fail too. It must be retried, and at the end a person must be informed.
- Doing the step that cannot be undone, such as sending the parcel, too early.

## Follow-ups
### What does the user see during the saga?
A clear state such as "We are processing your order". The result comes a little later by message or on the page.
### What is eventual consistency?
For a short time the services may show different data. After all events are processed, they agree. The business must accept this, so I talk about it early.

# What do an API gateway and service discovery do?
id: gateway-discovery
subtopic: Infrastructure
difficulty: 2
levels: mid, senior
keywords: single entry, routing, authentication, rate limit, tls, kubernetes service, eureka, load balancing, dns
sources: [Microservices.io: API gateway](https://microservices.io/patterns/apigateway.html) | [Kubernetes: Service](https://kubernetes.io/docs/concepts/services-networking/service/)
check: single entry point for all clients | method for exposing a network application

## Answer
An API gateway is the one door for all clients. The browser or the mobile app knows only the gateway, which sends each request to the right service. Things that every service needs can happen there once, such as TLS, checking the token, limits for each client, and access logs. In the Spring world that is Spring Cloud Gateway, and in the cloud it is often a ready product.

Service discovery answers another question: where is the payment service right now? Instances come and go, and their addresses change. With Eureka, each instance registers itself, and the others ask Eureka for the address. In Kubernetes I do not need that, because a Kubernetes `Service` has a fixed name, such as `http://payment`, and sends the request to a pod that is ready.

I am careful with three points. The gateway must stay thin, because if business logic goes into it, every team has to wait for the gateway team. It must run on several instances, since everything is down when it is down. And it must not be the only protection. A request can also come from inside the network, so each service still checks the token and whether this user may see this data.

## Simple
The gateway is the reception of a big building. Visitors do not need to know the rooms. Service discovery is the list at the reception that says who sits where today.

## Mistakes
- Checking security only at the gateway and trusting every call from inside.
- Adding Eureka in Kubernetes out of habit.

## Follow-ups
### What is the difference between a gateway and a load balancer?
A load balancer spreads requests over equal instances. A gateway understands the API: it chooses the service by the path, checks tokens and can change the request.
### What is a backend for frontend?
A small gateway for one kind of client, for example one for mobile and one for web. Each gets exactly the data that it needs.

# When should services talk with REST, and when with messages?
id: sync-vs-async
subtopic: Communication
difficulty: 2
levels: mid, senior
type: comparison
keywords: synchronous, asynchronous, event, queue, coupling, availability, answer now, retry, eventual
sources: [Microsoft: Interservice communication in microservices](https://learn.microsoft.com/en-us/azure/architecture/microservices/design/interservice-communication)
check: Reduced coupling. The message sender doesn't need to know about the consumer

## Answer
I ask one question first: does the caller need the answer right now? If the user wants to see a price, the answer is yes, so I use REST or gRPC. If something has happened and others should react to it, I use a message. After an order, for example, the email, the statistics and the warehouse can all follow a little later.

With REST, both services must be up at the same time. If service A calls B, and B calls C, the times add up, and the risks do too. If each is available 99.9% of the time, the three together reach only about 99.7%. With messages, the order service saves its event and is finished. If the email service is down for ten minutes, the messages wait and nothing is lost. A new service can also listen to the event without any change in the order service.

Messages have their price too. The result comes later, so the user interface must be able to show "in progress". A message can arrive twice or in the wrong order, and the receiver must handle that. It is also harder to follow what happened, so each message needs a trace ID.

In practice I mix both and use REST for questions and events for "this has happened". What I avoid is a long chain of REST calls behind one click.

## Simple
REST is a phone call: you get the answer at once, but the other person must be there. A message is a letter: you can go on with your work, and the answer comes later.

## Mistakes
- Using a queue and then waiting for the answer in the same request. That has the disadvantages of both.
- Calling five services one after the other, when they could run at the same time.

## Follow-ups
### When would you use gRPC?
Between my own services, when there are many calls and speed matters. The contract is strict and the messages are small. For public APIs, REST with JSON is easier for others.
### How do you keep a slow service from blocking everything?
With a timeout on each call, a circuit breaker and a plan B, such as saved data.

# Each service has its own database. How do you show data from several services on one page?
id: data-across-services
subtopic: Data consistency
difficulty: 3
levels: mid, senior
type: scenario
keywords: database per service, api composition, cqrs, read model, event, join, n+1, copy, stale
sources: [Microservices.io: API composition](https://microservices.io/patterns/data/api-composition.html) | [Microservices.io: CQRS](https://microservices.io/patterns/data/cqrs.html)
check: in-memory join | view database

## Answer
I cannot write a SQL join over two services, and I should not read the tables of another team, because they could then no longer change them without breaking my service. There are two good ways to solve this.

The first is API composition. One service, or a backend for the frontend, calls the order service and the customer service and puts the results together. It is simple, and the data is fresh. I make independent calls at the same time, and I load the customers of all 50 orders with one request, because otherwise I have the N+1 problem again, this time over the network. I also decide what the page shows if one service does not answer.

The second is a copy for reading. The services send events when something changes, and a separate read model stores exactly what the page needs. This is the idea of CQRS, where writing and reading use different models. Reading is then very fast, and I can filter and sort over all the data. In return there is more code, the data is a little old, and I need a way to build the copy again from the start.

I begin with composition and change to a read model when the page needs searching or sorting over data from several services, because composition does that badly. If I need such joins everywhere, the borders of the services are probably wrong.

## Simple
Either you ask each department every time, or you keep your own copy of the list and they tell you about each change.

## Mistakes
- Sharing one database between all services "only for reading".
- Loading thousands of rows from two services and joining them in memory.

## Follow-ups
### What do you store from another service?
Only what I need, such as the ID and the name. For an order I also keep the price and the address from the time of the order, because they must not change later.
### What if an event is lost and the copy is wrong?
I use the outbox pattern, so that events are not lost, and a job that compares the data regularly and repairs it.

# A request goes through five services and fails. How do you find the problem?
id: distributed-tracing
subtopic: Operations
difficulty: 2
levels: mid, senior
type: scenario
keywords: trace id, span, correlation, opentelemetry, micrometer, logs, traceparent, sampling, propagate
sources: [OpenTelemetry: Context propagation](https://opentelemetry.io/docs/concepts/context-propagation/)
check: correlated with each other | traceparent

## Answer
I need one ID that goes with the request through all services, called the trace ID. The first service creates it and sends it in a header, usually `traceparent`, with every call, and each service writes it into its logs. When a user reports an error, I take the ID from the error message and find the log lines of all five services together.

Tracing shows even more. Each piece of work, such as an HTTP call or a SQL query, is a span with a start and an end, and a tool such as Jaeger or Tempo draws the spans as bars below each other. I can see at once that service C waited 4 seconds for its database, and that the other services only waited for C. In Spring Boot 3 and later, Micrometer Tracing does most of this, and I add the exporter.

The ID can get lost in some places. If I create the `RestClient` myself instead of using Spring's builder, the header is not added. In `@Async` methods I must copy the context to the other thread, and in Kafka the ID has to travel in the message headers.

Because there is so much data, we often save only a part of the traces, but I try to keep all the ones with errors. Each service should also log an error once with the ID, and not at every layer. And before I look at any tool, I ask the simple question: what was deployed last?

## Simple
It is like a parcel number. Every station scans it, so you can see where the parcel is and where it waited too long.

## Mistakes
- Searching the logs by time only. With many users, the lines of different requests are mixed.
- Writing personal data into traces.

## Follow-ups
### What is the difference between a trace and a log?
A trace shows the way of one request and how long each step took. A log tells what happened inside a step. The trace ID connects them.
### What do you give the user when something fails?
A neutral message and the trace ID. Support can then find the exact request.

# How would you limit the number of requests per client?
id: rate-limiting
subtopic: Operations
difficulty: 3
levels: mid, senior
type: scenario
keywords: token bucket, redis, 429, retry-after, gateway, several instances, atomic, per user, burst
sources: [RFC 6585: Additional HTTP status codes](https://www.rfc-editor.org/rfc/rfc6585.html) | [Spring Cloud Gateway: RequestRateLimiter](https://docs.spring.io/spring-cloud-gateway/reference/spring-cloud-gateway-server-webflux/gatewayfilter-factories/requestratelimiter-factory.html)
check: too many requests in a given amount of time | token bucket

## Answer
First I ask what we want to protect. It may be the login against guessing passwords, an expensive search, or a fair share for each customer. The answer decides the number and the key, such as the user, the API key or the IP address.

The most common method is the token bucket. Each client has a bucket with, for example, 20 tokens, and 10 new tokens come in every second. Each request takes one, and if the bucket is empty, the answer is 429 "Too Many Requests", with a `Retry-After` header that says when to try again. This allows short bursts but not a permanently high load. A simple counter per minute is easier, but a client can send double the amount at the border between two minutes.

With several instances, a counter in the memory of each one is not correct, because with four instances a client would get up to four times the limit. I therefore keep the counter in Redis. Reading and reducing it must be one atomic step, for example with a Lua script, since otherwise two requests can take the same token. I would not write this myself, because a gateway or a library such as Bucket4j can do it.

I also decide what happens when Redis is down. For a normal API I let the requests through, but for the login I would rather block them. And I log who is limited, because sometimes it is a good customer with a bug.

## Simple
Each guest gets 20 coins, and a new coin every few seconds. Each drink costs one coin. No coin, no drink until the next one comes.

## Mistakes
- Counting only in memory, although there are several instances.
- Limiting by IP address only. A whole company can share one address.

## Follow-ups
### What is the difference between a rate limiter and a circuit breaker?
The rate limiter protects my service from too many callers. The circuit breaker protects my service when another service is in trouble.
### Where do you put the limit?
General limits belong in the gateway. Limits that need business knowledge, such as "three password resets per day", belong in the service.
