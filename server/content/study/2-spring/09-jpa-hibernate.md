---
technology: Spring and Spring Boot
topic: JPA and Hibernate
checked: 2026-12-15
---
# What is the N+1 query problem, and how do you fix it?
id: n-plus-one
subtopic: Performance
levels: mid, senior
keywords: join fetch, EntityGraph, batch size, lazy, one query, projection, pagination, log
sources: [Hibernate ORM User Guide: Fetching](https://docs.hibernate.org/orm/6.6/userguide/html_single/#fetching) | [Spring Data JPA: Entity graphs](https://docs.spring.io/spring-data/jpa/reference/jpa/query-methods.html)
check: N+1 | @EntityGraph

## Answer
The problem starts when I load a list with one query and Hibernate then runs one more query for each row to load its related data. For 100 orders that makes 101 queries. In development nobody notices it, because there are only ten rows, but in production the page gets slow. I find it by counting the queries in the SQL log.

To fix it, I load the related data in the same query with `JOIN FETCH` or `@EntityGraph`. I can also load it in groups with batch fetching, or read only the columns I need into a DTO. Changing the mapping to `EAGER` is not a fix, because it loads the data everywhere, and a JPQL query can still cause N+1.

There is one trap with pages. If I use `JOIN FETCH` on a list together with paging, Hibernate loads everything and cuts the page in memory. I therefore load the 50 IDs first and then the orders with their items. To make sure that the problem does not come back, I write a test that counts the queries.

## Simple
You go to the shop 100 times to buy 100 things. Write a list and go once.

## Code
```java
@Query("select o from Order o join fetch o.customer where o.status = :status")
List<Order> findWithCustomer(OrderStatus status);

@EntityGraph(attributePaths = "items")
List<Order> findByCustomerId(Long customerId);
```

## Internals
Fetching a collection with a join repeats the parent row for every child. Together with pagination, Hibernate cannot use `LIMIT` in SQL and cuts the page in memory, with a warning. For pages I load the IDs first and then the orders with their items, or I set `hibernate.default_batch_fetch_size`.

## Mistakes
- Switching the mapping to `EAGER`. It loads the data everywhere, and JPQL queries can still cause N+1.
- Fetching two `List` collections in one query. Hibernate throws `MultipleBagFetchException`.

## Follow-ups
### How do you stop it from coming back?
With a test that counts the statements, through Hibernate's statistics or a data source proxy, and fails when the number grows with the data.
### Which associations are eager by default?
`@ManyToOne` and `@OneToOne` are eager, and `@OneToMany` and `@ManyToMany` are lazy. I set the first two to `LAZY` explicitly.

# What are the states of a JPA entity?
id: entity-states
subtopic: Persistence context
levels: mid
keywords: transient, managed, detached, removed, dirty checking, flush, merge, persist
sources: [Hibernate ORM User Guide: Persistence context](https://docs.hibernate.org/orm/6.6/userguide/html_single/#pc)
check: managed or persistent | detached

## Answer
An entity can be in four states. A new object is transient, because JPA does not know it yet. After `persist`, or when I load it, it is managed. When the session closes, it is detached, and after `remove` its row is deleted at the next flush.

Hibernate watches managed entities and saves my changes by itself, even without a call to `save`. This explains a strange effect: if I load an entity in a transaction and change a field only to show it nicely, that change ends up in the database. Changes to a detached entity are not saved. `merge` copies it into a managed object and returns that one, so I must continue with the returned object and not with the one I passed in.

Watching also costs memory. If I load 50,000 entities in one transaction, Hibernate keeps all of them plus a copy of their values. In such a case I work in batches and call `clear()`, or I use one direct `UPDATE`.

## Simple
Managed: Hibernate is watching and saves your changes. Detached: nobody is watching any more. Transient: Hibernate has never seen it.

## Code
```java
@Transactional
public void rename(Long id, String name) {
    Customer customer = customers.findById(id).orElseThrow();
    customer.setName(name);          // managed: the UPDATE runs at commit, no save() needed
}
```

## Internals
The persistence context keeps one instance per ID and a copy of its loaded state for comparison. Loading 50,000 entities in one transaction therefore costs a lot of memory and slows down each flush. For bulk work I clear it regularly or use a direct `UPDATE`.

## Mistakes
- Going on with the object passed to `merge`. The managed one is the return value.
- Changing an entity only to format it for output, inside a transaction. The change is saved.

## Follow-ups
### When does a flush happen?
Before commit, before a query that could be affected by pending changes, and when you call `flush()`.
### What does save() in Spring Data do?
It calls `persist` for a new entity and `merge` for others. If you set the ID yourself, it assumes that the entity exists and runs a `SELECT` first. Implementing `Persistable` avoids that.

# What causes LazyInitializationException, and is open-in-view a good fix?
id: lazy-initialization
subtopic: Fetching
levels: mid, senior
type: scenario
keywords: session closed, detached, open-in-view, fetch, dto, transaction, connection, serialization
sources: [Spring Boot: Open EntityManager in View](https://docs.spring.io/spring-boot/reference/data/sql.html) | [Hibernate ORM User Guide: Fetching](https://docs.hibernate.org/orm/6.6/userguide/html_single/#fetching)
check: spring.jpa.open-in-view to false

## Answer
The exception appears when I use lazy data after the Hibernate session has closed, often while the entity is turned into JSON. Spring Boot hides the problem by default with open-in-view, which keeps the session open until the response is done.

I switch that off, because it hides extra queries and can hold a database connection for the whole request. Instead, the service loads what it needs with a fetch join, copies it into a DTO, and returns the DTO. If a controller returns the `Order` entity itself, Jackson walks to the customer, from there to all of the customer's orders, and so on. One request can then cause hundreds of queries or never end. A DTO stops that and also protects the API when I rename a column.

Two popular "fixes" are wrong. Making everything `EAGER` loads too much everywhere, and `enable_lazy_load_no_trans` opens a new session for each access, which brings the N+1 problem back.

## Simple
You ask for the rest of the data after the shop has closed. Buy everything you need while it is still open.

## Example
An endpoint returns an `Order` entity. Jackson walks through the customer, then all of the customer's orders, then their items. One request causes hundreds of queries, and in the worst case endless recursion. A DTO stops this at a clear border.

## Mistakes
- Setting `hibernate.enable_lazy_load_no_trans=true`. It opens a new session for each access and brings the N+1 problem back.
- Making the association eager to silence the error.

## Follow-ups
### Why is open-in-view on by default?
It makes the first steps easier, and changing the default would break many applications. Boot logs a warning at startup to make you decide.
### Entities or DTOs in the API?
DTOs. The entity follows the database, and the API is a contract with clients. Mixing them makes each hard to change and can expose fields by accident.

# Optimistic or pessimistic locking: when do you use which?
id: jpa-locking
subtopic: Concurrency
difficulty: 3
levels: mid, senior
type: comparison
keywords: version, select for update, OptimisticLockException, retry, conflict, contention, deadlock, timeout
sources: [Hibernate ORM User Guide: Locking](https://docs.hibernate.org/orm/6.6/userguide/html_single/#locking) | [Spring Data JPA: Locking](https://docs.spring.io/spring-data/jpa/reference/jpa/locking.html)
check: @Version | @Lock

## Answer
Optimistic locking uses a `@Version` column. When I save, Hibernate checks that the version is still the one I read, and if somebody else changed the row, I get an exception and can try again. Nobody has to wait, so this is my default. Pessimistic locking uses `SELECT ... FOR UPDATE`, which locks the row and makes others wait.

Suppose two employees edit the same contract. Without a version, the second save silently overwrites the first one. With `@Version`, the second person sees the message "Somebody changed this in the meantime". For that to work, the version must go to the browser and come back with the form. If I read the row again just before saving, I lose the protection.

I choose pessimistic locking when many users change the same row or when trying again is expensive, and I keep the transaction short with a lock timeout. A retry after a conflict has to start a new transaction. For a simple counter such as stock I need neither, because one `UPDATE` with `WHERE qty > 0` is the fastest.

## Simple
Optimistic: work freely and check at the end whether somebody else changed it. Pessimistic: lock the door first, so nobody else can come in.

## Code
```java
@Entity class Account {
    @Id Long id;
    @Version long version;
    BigDecimal balance;
}

@Lock(LockModeType.PESSIMISTIC_WRITE)
@Query("select a from Account a where a.id = :id")
Optional<Account> findForUpdate(Long id);
```

## Example
Two employees edit the same contract. The second save gets a conflict, and the user sees "someone changed this in the meantime" instead of silently overwriting the first change. For this, the version must go to the browser and come back with the form.

## Alternatives
For counters and stock, a single atomic `UPDATE ... SET qty = qty - 1 WHERE qty > 0` needs no extra lock and is the fastest.

## Mistakes
- Retrying inside the same transaction. It must start again and read fresh data.
- Reading the row again before the save and using the new version. This switches the protection off.

## Follow-ups
### Do bulk updates respect the version?
No. A JPQL `UPDATE` bypasses it, unless you use Hibernate's `update versioned` or increase the version in the query yourself.
### How do you avoid deadlocks with pessimistic locks?
Lock rows in a fixed order, for example by ID, and keep the transaction short.

# What is the difference between the first-level and second-level cache in Hibernate?
id: hibernate-caches
subtopic: Caching
levels: mid, senior
type: comparison
keywords: session, shared, persistence context, query cache, region, stale, read-mostly, eviction
sources: [Hibernate ORM User Guide: Caching](https://docs.hibernate.org/orm/6.6/userguide/html_single/#caching)
check: second-level cache

## Answer
The first-level cache is always on and belongs to one session, which usually means one transaction. If I load the same ID twice, I get the same object without a second query. The second-level cache is optional, is shared by the whole application, and needs a library such as Ehcache or Infinispan.

The second one helps with data that is read often and changes rarely, such as countries. It has limits, though. With several instances it can show old data if the caches are not kept in sync, and if somebody changes the data directly with SQL, Hibernate does not know it.

I do not start with this cache when something is slow. First I look for N+1 queries and missing indexes, because a cache only hides them. Often a normal `@Cacheable` on the service method helps more, since it stores the finished result and lets me control how long it stays. I never cache things that must always be exact, such as an account balance or the stock.

## Simple
First level: your own notes for this one task. Second level: a notice board that the whole office shares.

## Internals
The second-level cache stores the field values by ID, not the entity object, so it helps `findById` and associations but not other queries. The query cache stores only the IDs of a result and is invalidated whenever one of the tables changes. It rarely pays off for tables that are written often.

## Alternatives
Caching the finished DTO with `@Cacheable` in the service often gives more, because it saves the mapping and the joins as well, and you control the expiry.

## Mistakes
- Turning the cache on before fixing N+1 queries or a missing index.
- Changing data with SQL outside Hibernate. The cache does not notice.

## Follow-ups
### Does a JPQL query use the first-level cache?
It always goes to the database. But for rows whose entities are already managed, Hibernate returns the existing objects, including their unsaved changes.
### Which data should never be cached this way?
Data that must be exact at every moment, such as balances and stock, and data with strict access rules.

# How do cascade types and orphanRemoval work?
id: cascade-orphan
subtopic: Mapping
levels: mid
keywords: parent, child, CascadeType, persist, remove, aggregate, many-to-many, helper, owning side
sources: [Hibernate ORM User Guide: Associations](https://docs.hibernate.org/orm/6.6/userguide/html_single/#associations)
check: orphanRemoval

## Answer
Cascade passes an action from the parent to its children, so when I save an order, its items are saved too. `orphanRemoval` goes one step further: if I take an item out of the order's list, its row is deleted.

I use both only when the parent really owns the children, as an order owns its items. I never use cascade remove on a many-to-one or many-to-many association, because deleting one order could then delete the customer or a shared product.

There are some practical traps. When both sides know each other, only the side with the foreign key is saved, so I write a small method `addItem` that sets both sides. With `orphanRemoval` I must change the existing list, since Hibernate throws an exception if I replace it with a new one. Deleting a parent with thousands of children is also slow, because Hibernate loads and deletes each child separately. For that I use one delete query or `ON DELETE CASCADE` in the database.

## Simple
Cascade: what happens to the parent also happens to the children. Orphan removal: a child without a parent is deleted.

## Code
```java
@OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)
private List<OrderItem> items = new ArrayList<>();

public void addItem(OrderItem item) {
    items.add(item);
    item.setOrder(this);        // the owning side writes the foreign key
}
```

## Mistakes
- Setting only one side of the association. Only the owning side, the one with the foreign key, is written.
- Replacing the list with a new one when `orphanRemoval` is on. Hibernate throws an exception. Change the existing list instead.

## Follow-ups
### What is the owning side?
The side that holds the foreign key column, usually `@ManyToOne`. The other side refers to it with `mappedBy` and is read-only for the database.
### Is deleting a parent with 10,000 children efficient?
No. Hibernate loads them and deletes each row. A foreign key with `ON DELETE CASCADE` or a bulk `DELETE` is much faster.

# How would you insert 100,000 rows with JPA?
id: batch-inserts
subtopic: Performance
difficulty: 3
levels: mid, senior
type: scenario
keywords: jdbc.batch_size, identity, sequence, flush, clear, order_inserts, JdbcTemplate, copy, chunk
sources: [Hibernate ORM User Guide: Batching](https://docs.hibernate.org/orm/6.6/userguide/html_single/#batch)
check: Hibernate disables insert batching at the JDBC level transparently if you use an identity identifier generator

## Answer
I set `hibernate.jdbc.batch_size` to about 50, so that Hibernate sends many inserts together. After each batch I call `flush()` and `clear()`, because the memory fills up otherwise. I use a sequence for the IDs, since Hibernate cannot batch the inserts with IDENTITY columns.

Many people think that `saveAll` is already a batch, but without `batch_size` it still sends one insert for each row. I check that batching works with Hibernate's statistics, because the normal SQL log looks the same in both cases.

I also split the job into several transactions, so that one error does not undo everything. To restart it safely, I save how far it got and add a unique key that prevents duplicates. Spring Batch has all of this ready. If I do not need entities at all, `JdbcTemplate.batchUpdate` is faster, and for a real mass import the bulk load of the database, such as PostgreSQL's `COPY`, is the best choice.

## Simple
Do not carry the bricks one by one, and do not carry all of them at once. Take 50 at a time and empty your hands after each trip.

## Code
```java
for (int i = 0; i < rows.size(); i++) {
    em.persist(rows.get(i));
    if ((i + 1) % 50 == 0) {
        em.flush();
        em.clear();
    }
}
```

## Internals
A sequence with `allocationSize = 50` reserves 50 IDs with one call. `hibernate.order_inserts=true` groups inserts by table, because a batch can hold only one kind of statement. With PostgreSQL, the driver option `reWriteBatchedInserts=true` turns a batch into multi-row inserts.

## Mistakes
- Believing that `saveAll` is a batch by itself. Without `batch_size`, it sends one insert per row.
- Giving the `allocationSize` a different value than the increment of the database sequence.

## Follow-ups
### How do you make the job restartable?
Save the last processed position with each chunk, and add a unique key, so that repeated rows are skipped. Spring Batch offers this ready-made.
### How do you check that batching works?
With Hibernate statistics or a data source proxy that logs the batch size. The normal SQL log shows single statements even when they are batched.

# You must process ten million rows, and loading them causes OutOfMemoryError. What do you do?
id: process-millions-of-rows
subtopic: Large data
difficulty: 3
levels: mid, senior
type: scenario
keywords: chunk, page, keyset, stream, fetch size, clear, restart, batch, SKIP LOCKED, idempotent
sources: [Spring Batch: Chunk-oriented processing](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing.html)
check: written out within a transaction boundary

## Answer
I never load all of them with `findAll()`. I work in chunks instead: I read 1,000 rows, process them, write the result, commit, and take the next 1,000. The memory use then stays the same, whether there are ten thousand rows or ten million. Before I write any code, though, I ask whether one SQL statement can do the whole job, because an `UPDATE ... WHERE` inside the database is often much faster.

How I read the next chunk is important. With `OFFSET` the database has to skip more and more rows, so each chunk is slower than the one before. I continue from the last ID instead, with `WHERE id > ? ORDER BY id LIMIT 1000`. With JPA I also call `clear()` after each chunk, because otherwise Hibernate keeps every entity in memory. Often I read only the columns I need into a DTO, or use `JdbcTemplate`.

A job like this will fail at some point, so it must be able to restart. I save the last finished ID with each chunk and make the processing safe to repeat.

To go faster, I split the ID range and let several workers run, while I watch the database so that normal users do not suffer. Spring Batch already offers chunks, restart and skipping of bad rows, so I do not write that myself.

## Simple
Do not try to eat the whole cake at once. Cut a slice, eat it, remember where you stopped, and cut the next one.

## Mistakes
- One transaction for the whole job. If it fails after three hours, everything is lost.
- Using a page number while the job changes the same rows. Rows are then skipped.

## Follow-ups
### What about a Stream from a repository?
It works if the driver really reads in parts. With PostgreSQL I need a fetch size and an open transaction. Otherwise the driver loads everything. I also detach the entities while I read.
### What do you do with rows that fail?
I write them with the reason to an error table and go on. If there are too many, the job stops, because then something bigger is wrong.
