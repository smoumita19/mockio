---
technology: Spring and Spring Boot
topic: Transaction management
checked: 2026-12-15
---
# How does @Transactional work internally?
id: transactional-internals
subtopic: Basics
levels: mid, senior
keywords: proxy, TransactionInterceptor, commit, rollback, thread, connection, ThreadLocal, transaction manager
sources: [Spring Framework: Understanding declarative transactions](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-decl-explained.html) | [Spring Framework: Using @Transactional](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)
check: enabled via AOP proxies

## Answer
Spring puts a proxy in front of the bean. When another bean calls a method with `@Transactional`, the proxy starts a transaction and then calls the real method. If the method ends normally, the proxy commits, and if it throws a runtime exception or an error, it rolls back.

The database connection is tied to the current thread. All repositories that I call in that thread therefore use the same transaction, while work in another thread does not. With JPA, the SQL is often sent only at the commit, after the last line of my method. A `try-catch` around `save()` may then miss a duplicate key error, so I use `saveAndFlush()` or catch the error outside the transaction.

I also keep transactions short. If I call another service inside one, I hold a database connection the whole time, and under load the pool runs empty. I put the annotation on the service method, because one use case is one unit of work.

## Simple
The proxy says "start", lets your method work, and then says "save" if all went well or "undo" if it failed.

## Internals
With JPA, the commit first flushes the persistence context, so SQL and constraint errors may appear only at the end, after the last line of the method. That is why a `try-catch` inside the method can miss them.

## Example
A service saves an order with a duplicate number and catches the exception around `save()`. The insert is sent at commit, so the catch block never sees it. `saveAndFlush()`, or a catch outside the transactional method, works.

## Mistakes
- Keeping a transaction open during a slow remote call. It holds a database connection the whole time.
- Putting `@Transactional` on every class by habit instead of on the service method that is one unit of work.

## Follow-ups
### What does readOnly = true do?
Hibernate skips change detection, which saves time and memory. The driver or a routing data source may also send the query to a replica. It is a hint and does not always prevent writes.
### Where should the annotation go, on the controller, service or repository?
On the service, because one use case is one unit of work. Spring Data repositories already have their own, which join the outer transaction.

# Explain transaction propagation. When do you use REQUIRES_NEW?
id: propagation
subtopic: Propagation
difficulty: 3
levels: mid, senior
keywords: REQUIRED, REQUIRES_NEW, NESTED, suspend, second connection, audit, join, rollback-only, savepoint
sources: [Spring Framework: Transaction propagation](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html)
check: always uses an independent physical transaction | UnexpectedRollbackException

## Answer
Propagation says what happens when a transactional method is called inside another transaction. `REQUIRED` is the default, and it joins the running transaction or starts one if there is none. `REQUIRES_NEW` pauses the outer transaction and runs its own. `NESTED` sets a savepoint inside the same transaction.

I use `REQUIRES_NEW` for something that must be saved even if the main work fails, such as an audit record. It needs a second database connection while the first one is still held. If every thread holds one connection and waits for another, the pool is empty and nobody can go on, so I use it carefully.

The most common surprise comes with `REQUIRED`. The inner method throws, and the outer one catches the exception and continues. At the end I get an `UnexpectedRollbackException`, because both share one transaction that was already marked for rollback. And if I call the inner method from the same class, the annotation has no effect at all.

## Simple
`REQUIRED`: get into the car that is already driving. `REQUIRES_NEW`: take your own car, so an accident in the other one does not stop you.

## Internals
`REQUIRES_NEW` needs a second connection while the first one is still held. If every thread holds one connection and waits for a second, the pool is empty and nothing can continue. The pool must be larger than the number of concurrent threads, or the design should avoid the second transaction.

## Example
An inner method with `REQUIRED` throws, and the outer method catches the exception and goes on. At the end the commit fails with `UnexpectedRollbackException`, because the inner failure had already marked the shared transaction as rollback-only.

## Mistakes
- Calling the `REQUIRES_NEW` method from the same class. The proxy is bypassed, and it joins the outer transaction.
- Expecting the inner transaction to see uncommitted changes of the outer one. It does not, and it can even wait for the outer one's locks.

## Follow-ups
### What do SUPPORTS, MANDATORY and NEVER do?
`SUPPORTS` joins a transaction if there is one. `MANDATORY` throws if there is none. `NEVER` throws if there is one.
### Does JPA support NESTED?
In general, no. Savepoints work with plain JDBC, but the JPA persistence context is not rolled back with them.

# What are the isolation levels, and which problems do they prevent?
id: isolation-levels
subtopic: Isolation
difficulty: 3
levels: mid, senior
keywords: dirty read, non-repeatable, phantom, read committed, repeatable read, serializable, mvcc, lost update, write skew
sources: [PostgreSQL: Transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html) | [MySQL: InnoDB isolation levels](https://docs.oracle.com/cd/E17952_01/mysql-8.4-en/innodb-transaction-isolation-levels.html)
check: Read Committed is the default isolation level in PostgreSQL | The default isolation level for InnoDB is REPEATABLE READ

## Answer
Isolation levels decide how much transactions that run at the same time can see of each other. There are three classic problems. A dirty read sees data that is not committed yet. A non-repeatable read means that I read the same row twice and get different values. A phantom read means that I run the same query twice and get new rows.

Read committed prevents the first problem, repeatable read prevents the first two, and serializable prevents all three. PostgreSQL and Oracle use read committed by default, while MySQL uses repeatable read. The details differ by product, so I check the manual of the database that we use.

A higher level is not the answer to everything. More common is the lost update, where two requests read stock 1, both sell the item, and both write 0. I keep the default level and solve this with one statement, `UPDATE stock SET qty = qty - 1 WHERE id = ? AND qty > 0`, or with a version column. If I do use serializable, the database may cancel my transaction, so the code must be able to run it again.

## Simple
How much of other people's unfinished or new work can you see while you work? A higher level shows you less of it, but it costs more.

## Example
Two requests read stock 1, both see enough, and both write 0. Read committed allows this lost update. This statement is safe at any level: `UPDATE stock SET qty = qty - 1 WHERE id = ? AND qty > 0`. I then check that one row was changed.

## Internals
Databases with MVCC keep several versions of a row, so readers do not block writers. The details differ by product. PostgreSQL's repeatable read also prevents phantom reads, which the SQL standard does not require, but it still allows write skew.

The fourth level, read uncommitted, stops none of the three problems. PostgreSQL accepts the setting but treats it as read committed.

## Mistakes
- Assuming that `@Transactional` alone prevents lost updates.
- Choosing serializable without handling the errors. The database may cancel a transaction, and the application has to retry it.

## Follow-ups
### What is write skew?
Two transactions read the same data and change different rows, and together they break a rule. For example, two doctors both go off call because each one sees the other still on duty.
### How do you set the level in Spring?
With `@Transactional(isolation = Isolation.SERIALIZABLE)`. It applies only when a new transaction starts, so it has no effect when the method joins an existing one.

# When does Spring roll back a transaction, and when not?
id: rollback-rules
subtopic: Rollback
difficulty: 1
levels: junior, mid
keywords: RuntimeException, checked, rollbackFor, caught, Error, commit, noRollbackFor
sources: [Spring Framework: Rolling back a declarative transaction](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html)
check: Checked exceptions that are thrown from a transactional method do not result in a rollback in the default configuration

## Answer
By default, Spring rolls back when a `RuntimeException` or an `Error` leaves the method. With a checked exception it commits, which surprises many people. I change that with `rollbackFor = Exception.class`, or I use only unchecked exceptions for business errors, which keeps the rule simple.

If I catch the exception inside the method, Spring does not see it and commits as well. A catch block that only logs the error can therefore leave half of the data saved. In that case I throw the exception again or mark the transaction for rollback myself. If I really want to go on after an error, I must decide clearly what should be saved.

A rollback also covers only the database. An email that was already sent, or a call to another service, is not undone, so I send the email only after the commit.

## Simple
Spring undoes the work only if it sees a runtime exception come out of the method. If you catch it inside, Spring thinks all is well.

## Code
```java
@Transactional(rollbackFor = ImportException.class)
public void importFile(Path file) throws ImportException {
    Batch batch = batches.save(new Batch(file));
    parser.parse(file).forEach(row -> rows.save(row.toEntity(batch)));
}
```

## Mistakes
- Catching and logging the exception, and expecting a rollback.
- Expecting a rollback to undo an email or an HTTP call. Only the database is rolled back.

## Follow-ups
### Why are checked exceptions treated differently?
It follows an old EJB convention: a checked exception was seen as an expected business result, not as a failure. Since Spring 6.2, `@EnableTransactionManagement(rollbackOn = ALL_EXCEPTIONS)` changes the default for the whole application.
### Can you roll back without throwing?
Yes: `TransactionAspectSupport.currentTransactionStatus().setRollbackOnly()`, or the status object in `TransactionTemplate`. Throwing is usually clearer.

# How do you save to the database and publish a message reliably?
id: transactional-outbox
subtopic: Distributed
difficulty: 3
levels: senior
type: scenario
keywords: outbox, at least once, idempotent, dual write, after commit, TransactionalEventListener, relay, debezium, saga
sources: [Spring Framework: Transaction-bound events](https://docs.spring.io/spring-framework/reference/data-access/transaction/event.html) | [Debezium: Outbox event router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html)
check: @TransactionalEventListener | outbox pattern

## Answer
The database and the message broker are two separate systems, so one write can work while the other fails. With the outbox pattern I save the order and a row for the event in the same database transaction. Another process reads that table, sends the events and marks them as sent.

The simpler ways both have a gap. If I send the message inside the transaction, the commit can still fail, and the others have then heard about an order that does not exist. If I send it after the commit, my service can crash in between, and the message is lost.

The outbox closes both gaps, but it can send an event twice if it crashes between sending and marking. I therefore give each event an ID, so that the receiver can ignore duplicates. The reading process can check the table every second, or a tool such as Debezium can read the database log. Old rows have to be deleted regularly.

## Simple
Put the letter in your own outbox together with the order. The postman collects it later. The letter may be delivered twice, but it is never forgotten.

## Internals
The relay can poll the table, with `FOR UPDATE SKIP LOCKED` so that several instances share the work. Or a tool such as Debezium reads the database log, which is faster and puts no polling load on the table. Events for one order need the same message key to stay in order.

## Alternatives
- `@TransactionalEventListener(phase = AFTER_COMMIT)`: simple, and it never announces an order that was rolled back. But the event is lost if the process dies right after the commit.
- Two-phase commit (XA): strong guarantees, but slow, and many brokers do not support it.

## Mistakes
- Publishing inside the transaction. If the commit then fails, consumers have seen an order that does not exist.
- Never deleting old outbox rows.

## Follow-ups
### How does a consumer detect duplicates?
Each event has an ID. The consumer stores it in the same transaction as its own change, with a unique constraint.
### How do you keep several services consistent?
With a saga: each service commits locally, and if a later step fails, earlier steps are undone by compensating actions, such as a refund. Users may see intermediate states for a moment.
