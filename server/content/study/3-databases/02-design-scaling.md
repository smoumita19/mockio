---
technology: Databases and SQL
topic: Database design and scaling
checked: 2026-12-15
---

# What does ACID mean?
id: acid
subtopic: Transactions
difficulty: 1
levels: junior, mid
keywords: atomicity, consistency, isolation, durability, commit, rollback, all or nothing, crash, constraint
sources: [PostgreSQL: Transactions tutorial](https://www.postgresql.org/docs/current/tutorial-transactions.html)
check: all-or-nothing

## Answer
ACID describes what I can expect from a transaction. Atomicity means all or nothing, so in a money transfer either both accounts change or none does. Consistency means that the rules of the database are still true at the end. Isolation means that transactions running together do not disturb each other, and durability means that committed data is safe even if the server crashes a second later.

Each letter has a practical side. For atomicity, I put everything that belongs together into one `@Transactional` method. For consistency, I use constraints in the database, because two requests at the same time can slip past a check in Java. For isolation, I remember that the default level still allows lost updates, so I protect important updates with a version or a lock. Durability comes from a log that the database writes to disk before it reports the commit.

The limit is important too, because ACID works inside one database. As soon as I also call another service or send a message, there is no common rollback. Then I need patterns such as the outbox or a saga, and the data is consistent only after a short time.

## Simple
A bank transfer: both bookings or none, no rule is broken, nobody sees the half-finished state, and after "done" it really is done.

## Mistakes
- Mixing up the C in ACID with the C in the CAP theorem. They mean different things.
- Thinking that a transaction alone protects against two requests that change the same row.

## Follow-ups
### How does the database survive a crash?
It writes each change to a log first. After a restart it reads the log, repeats the committed changes and ignores the unfinished ones.
### Do NoSQL databases have ACID?
Some do, partly. MongoDB, for example, changes one document atomically and also supports transactions over several documents, at a higher cost.

# SQL or NoSQL: how do you choose?
id: sql-vs-nosql
subtopic: Choosing a database
difficulty: 2
levels: mid, senior
type: comparison
keywords: relational, document, key-value, joins, transactions, schema, scale, access pattern, consistency
sources: [MongoDB: Data modeling](https://www.mongodb.com/docs/manual/data-modeling/)
check: accessed together should be stored together

## Answer
I start with a relational database such as PostgreSQL, unless I have a clear reason not to. Most business data has relations, such as customers, orders and payments. I get joins, transactions and constraints, and I can later ask questions that I did not plan for. One good server with the right indexes is enough for very many applications.

NoSQL is not one thing, so I look at what each kind is good at. A key-value store such as Redis is very fast for caches and sessions. A document database such as MongoDB stores a whole object together, which fits data that differs from case to case, such as products with different attributes. A wide-column store such as Cassandra handles a huge number of writes over many servers, and a search engine such as Elasticsearch is made for full-text search.

The main difference is in the design. In SQL, I model the data and then write the queries. In most NoSQL databases, I must know the queries first and store the data in the form in which I read it, so it is expensive if the questions change later.

To decide, I ask what the reads and writes look like, how much data there is, whether I need transactions over several objects, and whether the team can run it. Many systems use both, for example PostgreSQL for the orders with Redis or Elasticsearch beside it.

## Simple
SQL is a tidy cupboard with a drawer for each kind of thing. You can combine things in any way. A document database is a set of packed boxes: very quick if you need exactly that box.

## Mistakes
- Choosing NoSQL "because it scales", with 50 GB of data.
- Saying that NoSQL has no schema. The schema is then in the code, and old documents still have the old form.

## Follow-ups
### Can PostgreSQL store JSON?
Yes, in a `jsonb` column, and it can have an index. Often that is enough for a few flexible fields.
### What is denormalization?
I store the same data in more than one place, so that reading is fast. The price is that I must update it everywhere.

# What is the difference between replication, partitioning and sharding?
id: replication-partitioning-sharding
subtopic: Scaling
difficulty: 3
levels: mid, senior
type: comparison
keywords: replica, primary, read, lag, partition, shard key, hot spot, horizontal, failover, cross-shard
sources: [PostgreSQL: Table partitioning](https://www.postgresql.org/docs/current/ddl-partitioning.html) | [PostgreSQL: Log-shipping standby servers](https://www.postgresql.org/docs/current/warm-standby.html) | [MongoDB: Shard keys](https://www.mongodb.com/docs/manual/core/sharding-shard-key/)
check: splitting what is logically one large table into smaller physical pieces | asynchronous by default | shard key

## Answer
Replication means full copies of the same data on several servers. One server, the primary, takes the writes, while the replicas copy them and answer reads. This helps when there are many reads, and a replica can take over if the primary fails. It does not help with too many writes, because every copy must do all of them.

Partitioning means that one big table is split into smaller pieces, usually inside the same database, for example one piece per month. A query for March then reads only that piece, and I can delete an old month in a moment.

Sharding means that the data is split over several servers, so that each has only a part and the writes are spread as well. The shard key, for example the customer ID, decides where a row goes, and choosing it is the most important decision. If I shard by country and 80% of the users live in one country, one server does most of the work. Queries and transactions over several shards become difficult, and changing the key later is painful.

I therefore go step by step: first indexes and better queries, then a cache, a bigger server, read replicas and partitioning, with sharding only at the end. With replicas I also think about the delay. If a user saves something and then reads from a replica that does not have it yet, the change seems to be lost, so I send such reads to the primary.

## Simple
Replication: three copies of the same book. Partitioning: one book in several volumes on the same shelf. Sharding: the volumes are in different libraries.

## Mistakes
- Suggesting sharding as the first step.
- Forgetting the delay of replicas, so that a user does not see their own change.

## Follow-ups
### What is a good shard key?
It spreads the data evenly, it appears in almost every query, and it never changes. The customer or tenant ID is often good. A date is usually bad, because all new rows go to one server.
### Do replicas slow down writes?
With asynchronous replication, hardly. With synchronous replication, each commit waits for a replica. That is safer but slower.
