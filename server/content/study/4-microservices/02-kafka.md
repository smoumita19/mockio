---
technology: Microservices and Kafka
topic: Kafka
checked: 2026-12-15
---

# How does Kafka work: topics, partitions, offsets and consumer groups?
id: kafka-basics
subtopic: Basics
difficulty: 2
levels: mid, senior
keywords: topic, partition, offset, consumer group, broker, log, replication, retention, parallel
sources: [Kafka: Introduction](https://kafka.apache.org/41/getting-started/introduction/) | [Kafka: Design](https://kafka.apache.org/41/design/design/)
check: are written to the same partition | exactly one consumer within each subscribing consumer group

## Answer
Kafka stores messages in topics. A topic is split into partitions, and each partition is a log in which new messages are added at the end and get a number, the offset. Reading does not delete a message. It stays for a set time, for example seven days, so several systems can read the same data, and I can read it again later.

Consumers work in groups. Inside one group, each partition belongs to exactly one consumer, and this is how they share the work. With 6 partitions, up to 6 consumers can work at the same time, and a seventh has nothing to do. Another group, for example the statistics, reads the same topic independently and has its own offsets, which say how far it has read.

Each partition has copies on several servers, called brokers. One copy is the leader, and if its server fails, another copy takes over.

When I create a topic, the number of partitions is the main decision, because it limits how many consumers can work in parallel. I can add more later, but then the same key can land in another partition, which breaks the order for that key, so I plan some reserve. A classic queue such as RabbitMQ works differently: there, a message is normally gone once it has been processed, and the broker sends it to the consumer.

## Simple
A topic is a diary that is split into several books. Each reader in a team takes some of the books and uses a bookmark. Another team can read the same books with its own bookmarks.

## Mistakes
- Adding more consumers than partitions and expecting more speed.
- Thinking that a message is deleted after it was read.

## Follow-ups
### When would you choose RabbitMQ or SQS and not Kafka?
For simple jobs in which each task is done once and then forgotten. They are easier to run. Kafka is strong with large amounts, several readers and reading again.
### What is a rebalance?
When a consumer joins or leaves the group, the partitions are shared out again. For a moment processing can stop, so I avoid consumers that come and go all the time.

# How do you keep messages in the right order in Kafka?
id: kafka-ordering
subtopic: Ordering
difficulty: 2
levels: mid, senior
type: scenario
keywords: key, partition, same key, order, idempotent producer, hot partition, version, threads
sources: [Kafka: Introduction](https://kafka.apache.org/41/getting-started/introduction/)
check: are written to the same partition

## Answer
Kafka keeps the order only inside one partition, not in the whole topic. I therefore have to make sure that messages that belong together go to the same partition, and I do that with the key. If the key is the order ID, then "created", "paid" and "shipped" of order 42 all land in the same partition and are read in that order. Different orders can still be processed in parallel, which is usually exactly what I need. A complete order over everything would need a single partition, and then only one consumer could work.

The order can still break in some places. If the consumer gives the messages to a thread pool, a later one can be finished first. If a message fails and I move it to a retry topic, the next ones overtake it. If somebody adds partitions, the same key may go to another one. On the producer side, the idempotent producer keeps the order when a send is repeated, and it is on by default in current versions.

Because of this, I do not trust the order alone. I put a version number or a time into each event, and the consumer ignores an event that is older than the state it already has. I also look at how the keys are spread, because if one big customer makes half of all messages, one partition has far too much work.

## Simple
Each customer always goes to the same counter, so their requests are handled one after the other. Different counters work at the same time.

## Mistakes
- Sending without a key and expecting the right order.
- Using a key with few values, such as the country. A few partitions then get everything.

## Follow-ups
### What do you do if one message of a key fails?
If the order is critical, I must stop this key until the message is solved, or park all later messages of the same key too. If not, I send the one message to the dead letter topic and go on.
### Does one partition mean one thread?
With the normal consumer, yes: the partition is processed by one consumer at a time. If I use more threads, I must split the work by key.

# A Kafka consumer gets the same message twice. Why, and how do you handle it?
id: kafka-duplicates
subtopic: Delivery guarantees
difficulty: 3
levels: mid, senior
type: scenario
keywords: at least once, at most once, exactly once, offset commit, idempotent, unique constraint, event id, transaction
sources: [Kafka: Design](https://kafka.apache.org/41/design/design/)
check: never lost but may be redelivered

## Answer
This is normal in Kafka. The consumer processes a message and then saves its offset. If it crashes after the work but before saving, the next consumer starts at the old offset and gets the message again. This is called "at least once", because nothing is lost but there can be duplicates. If I saved the offset first, I would get "at most once", where nothing comes twice but a message can be lost. For business data, I choose at least once.

The consumer must therefore be idempotent, which means that a second run changes nothing. Some updates are like that already, such as "set the status to PAID". For others, such as "add 10 points", I save the ID of the event in a table with a unique constraint, and I skip the message if the ID is already there. The ID and the change must be saved in the same database transaction, because otherwise there is again a gap between them.

Kafka also offers "exactly once", and this is a typical trap in the question. It works when I read from Kafka, calculate, and write the result back to Kafka, because the result and the offset are saved together. It does not cover my database, an email or a call to another service. For an outside call I send a key along, so that the other side can notice the duplicate.

## Simple
The postman is not sure whether you got the letter, so the postman brings it again. You check the number on the letter. If you already have it, you throw it away.

## Mistakes
- Saying "we turn on exactly once" and forgetting the database.
- Checking for the ID first and inserting it later, without a unique constraint.

## Follow-ups
### How long do you keep the event IDs?
At least as long as a message can come again. That depends on the retention time of the topic. Then a job deletes them.
### What does enable.auto.commit do?
The client saves the offsets in the background from time to time. Then a message can be marked as done before my work is finished. Spring Kafka normally turns it off and saves after the listener has finished.

# A message always fails in the consumer. What do you do?
id: kafka-poison-message
subtopic: Error handling
difficulty: 3
levels: mid, senior
type: scenario
keywords: retry, backoff, dead letter, poison, blocking, partition, deserialization, alert, replay
sources: [Spring for Apache Kafka: Handling exceptions](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html) | [Spring for Apache Kafka: Non-blocking retries](https://docs.spring.io/spring-kafka/reference/retrytopic.html)
check: DeadLetterPublishingRecoverer | non-blocking retry

## Answer
If I do nothing, the consumer tries this message again and again, and all messages behind it in the same partition wait. One bad message, also called a poison message, can therefore stop everything.

I start by separating two kinds of errors. Some go away by themselves, such as a database that is down for a moment, and for those I retry a few times with growing pauses. Others never go away, such as broken JSON. A retry makes no sense there, so the message goes directly to a dead letter topic, together with the error and its original place, and the consumer goes on.

In Spring Kafka, a `DefaultErrorHandler` with a `DeadLetterPublishingRecoverer` does this. If I want to wait longer, for example ten minutes, I use retry topics with `@RetryableTopic`, so that the partition is not blocked. The order of the messages is then no longer kept. For broken JSON I also need the `ErrorHandlingDeserializer`, because that error happens before my code is called.

A dead letter topic is useful only if somebody looks at it. I set an alert and keep a small tool that sends messages again after the bug is fixed. If suddenly every message fails, the problem is probably on our side, and it is better to stop the consumer than to move thousands of messages.

## Simple
One broken parcel blocks the belt. Try twice, then put it on the side table with a note, and let the others pass. And somebody must look at the side table.

## Mistakes
- Catching every exception and only logging it. The message is then lost without a trace.
- Retrying a validation error ten times.

## Follow-ups
### What happens if processing takes very long?
If the consumer does not ask for new messages within `max.poll.interval.ms`, Kafka thinks it is dead and gives the partition to another one. Then the message is processed twice. I take fewer messages at once or raise the limit.
### Can you send a dead letter back without harm?
Only if the consumer is idempotent and can handle an old event, because newer ones may already be processed.

# The consumer lag keeps growing. How do you find the cause and fix it?
id: kafka-consumer-lag
subtopic: Operations
difficulty: 3
levels: mid, senior
type: scenario
keywords: lag, partitions, consumers, throughput, batch, slow call, rebalance, hot key, alert, scale
sources: [Kafka: Design](https://kafka.apache.org/41/design/design/)
check: exactly one consumer within each subscribing consumer group

## Answer
Lag is the number of messages that are written but not yet processed. A short peak that goes down again is not a problem, because that is what the queue is for. If the lag grows all the time, we are slower than the producer.

First I look at the lag of each partition. If only one grows, there is a hot key or one message that always fails and blocks the rest. If all grow, the whole group is too slow, and I check what has changed: more messages, a new release, or a slower database. I also check whether the group does a rebalance again and again, which happens when processing takes so long that Kafka removes the consumer.

Then I make the processing faster. Usually the reason is one slow call per message, such as a single insert or an HTTP request, so working in batches helps the most. After that I add consumers, but only up to the number of partitions. If I need more, I must add partitions, and I think about the order of the keys before I do it. More consumers do not help, however, if the database behind them is already at its limit.

I set the alert on time and not only on the number, because "we are 15 minutes behind" says more than "100,000 messages".

## Simple
The queue at the counter grows. Look whether all counters are slow or just one, make each customer quicker, and only then open more counters.

## Mistakes
- Adding consumers when there are already as many as partitions.
- Jumping to the newest offset to bring the lag to zero. The skipped messages are never processed.

## Follow-ups
### How long would it take to catch up?
The lag divided by the difference between our speed and the producer's speed. With 600,000 messages and 1,000 more per second than come in, it is 10 minutes.
### What can be lost if the lag is very large?
If it is older than the retention time, Kafka deletes messages that we have not read yet. So I raise the retention early.
