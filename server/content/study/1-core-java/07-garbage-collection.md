---
technology: Core Java
topic: Garbage collection
checked: 2026-12-15
---
# How does garbage collection work in Java?
id: gc-basics
subtopic: Basics
difficulty: 1
levels: junior, mid
keywords: reachable, roots, generations, young, old, eden, survivor, minor, weak generational hypothesis
sources: [GC Tuning Guide 21: Garbage collector implementation](https://docs.oracle.com/en/java/javase/21/gctuning/garbage-collector-implementation1.html)
check: most objects survive for only a short period of time

## Answer
The garbage collector starts from the GC roots, such as local variables in running threads and static fields, and marks every object it can reach from there. Everything else is garbage and can be removed.

Most objects live only a short time, so the heap is split into a young and an old generation. New objects start in the young generation, which is cleaned often and quickly. Objects that survive several rounds move to the old generation, which is cleaned less often. For some parts of this work all threads must stop for a moment, but modern collectors do most of it while the application runs.

People often get two things wrong. Java does not count references, so two unused objects that point to each other are still removed. And `System.gc()` is only a request, not an order. The best way to help the collector is to create fewer unnecessary objects.

## Simple
Think of clearing a desk by picking up the few papers you still need and sweeping everything else away. The less you keep, the faster it goes, no matter how much rubbish there is.

## Internals
A young collection copies live objects from Eden and one survivor space to the other survivor space, or to the old generation when they are old enough. Copying leaves no gaps, so allocating a new object is only a pointer move inside the thread's own buffer.

## Mistakes
- Saying that Java uses reference counting. It traces reachability, so a cycle of unused objects is collected without trouble.
- Saying that `System.gc()` forces a collection. It is only a request.

## Follow-ups
### What are GC roots?
References that are alive by definition: local variables on thread stacks, static fields of loaded classes, JNI references and active threads.
### What is a stop-the-world pause?
A moment when all application threads stop so that the collector can work safely. Modern collectors do most of their work concurrently and keep these pauses short.

# How do you choose between G1, ZGC and Parallel GC?
id: choosing-a-collector
subtopic: Collectors
difficulty: 3
levels: mid, senior
type: comparison
keywords: pause, throughput, latency, region, concurrent, heap size, batch, default, generational
sources: [GC Tuning Guide 21: Available collectors](https://docs.oracle.com/en/java/javase/21/gctuning/available-collectors.html) | [JEP 439: Generational ZGC](https://openjdk.org/jeps/439) | [JEP 474: ZGC generational mode by default](https://openjdk.org/jeps/474) | [JEP 523: Make G1 the default in all environments](https://openjdk.org/jeps/523)
check: The HotSpot JVM will always select G1 | The Parallel Collector is also known as throughput collector | Generational ZGC

## Answer
I start with G1, the default, because it balances total speed and short pauses, with a pause target of 200 ms. If short pauses matter most, especially with a big heap, I test ZGC, whose pauses stay below a millisecond. If only the total run time matters, as in a nightly batch job, Parallel GC is often the best choice.

Short pauses are not free. ZGC works while the application runs, so it needs spare CPU and memory, which makes it a bad choice for a small container with one CPU. When I compare collectors, I use the same realistic load and look at the slowest 1% of requests, the CPU use and the memory.

Before I change anything, I check whether we simply create too much garbage. That is often the real problem, and a new collector would only hide it. I also do not copy long lists of GC flags from blogs, because most of them do harm today.

## Simple
G1 is the good all-round choice. ZGC is for very short pauses. Parallel is for finishing a big job fast, when nobody is waiting for an answer.

## Internals
- **Parallel**: stops the application and uses all cores. Simple and efficient, with long pauses on large heaps.
- **G1**: splits the heap into regions, marks concurrently, and cleans the regions with the most garbage first, within the pause target.
- **ZGC**: marks and moves objects while the application runs. A small check on each reference load, called a load barrier, corrects pointers to moved objects.

Version notes: before Java 27, the JVM chose the simple Serial collector by itself on small machines (one CPU or less than about 1.8 GB). Since Java 27, G1 is the default everywhere. Generational ZGC arrived in Java 21 as an option, became the default ZGC mode in Java 23, and has been the only mode since Java 24.

## Cons
- Concurrent collectors need spare CPU and free heap. If the application allocates faster than they can clean, threads have to wait.

## Mistakes
- Changing the collector before looking at the allocation rate. Creating less garbage often helps more.
- Still mentioning CMS as a choice. It was removed in Java 14.

## Follow-ups
### What does -XX:MaxGCPauseMillis do?
It is a goal for G1, not a guarantee. A lower value makes G1 collect fewer regions at a time, which costs throughput and may let the old generation fill up.
### What is Shenandoah?
Another low-pause collector with concurrent compaction. It is included in many OpenJDK builds but not in Oracle's.

# Your service has long GC pauses. What do you do?
id: long-gc-pauses
subtopic: Troubleshooting
difficulty: 3
levels: senior
type: scenario
keywords: gc log, allocation rate, full gc, humongous, heap size, profile, Xlog, promotion, old generation
sources: [GC Tuning Guide 21: G1 tuning](https://docs.oracle.com/en/java/javase/21/gctuning/garbage-first-garbage-collector-tuning.html) | [The java command (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html)
check: Humongous | -Xlog:gc

## Answer
First I check that garbage collection is really the cause, by comparing the pause times in the GC log with the times of the slow requests. Then I look at the kind of pause, because each kind points to a different problem.

Full collections mean that the old generation fills up, so I look for a leak, a heap that is too small, or very large objects. Long young collections mean that too many objects stay alive. In both cases I also find out which code creates the most objects, since creating less garbage usually helps more than tuning.

For example, the slowest requests may jump to two seconds once every hour, at exactly the time when a report job loads 500 MB of rows into a list. Reading the rows in pages removes the pauses without changing a single GC setting. I change one thing at a time, and I check the CPU limit too, because a container that is slowed down also has slow GC threads.

## Simple
Prove that GC is the problem, find out which kind of pause it is, and then try to create less garbage before you touch the settings.

## Internals
In G1, an object of at least half a region is "humongous". It goes straight to old regions and needs adjacent free ones. Many large byte arrays or JSON strings can therefore trigger extra cycles. Larger regions (`-XX:G1HeapRegionSize`) help, and so does streaming the data.

## Example
Every hour the p99 jumps to two seconds. The log shows full collections at the same times as a report job that loads 500 MB of rows into a list. Processing the report in pages removes the pauses, with no GC flags changed.

## Code
```
-Xlog:gc*:file=/logs/gc.log:time,uptime,level,tags:filecount=5,filesize=20m
jcmd <pid> JFR.start duration=120s filename=/tmp/profile.jfr
```

## Mistakes
- Copying a long list of GC flags from a blog. Most of them hurt on a modern JVM.
- Ignoring the CPU. If the container is throttled, GC threads get less time and every pause is longer.

## Follow-ups
### Which GC metrics do you put on a dashboard?
Pause time (maximum and p99), time spent in GC, heap use after collection, and the allocation rate.
### Can a bigger heap make things worse?
Yes. Collections happen less often, but each full collection has more to do, and a leak just takes longer to show. With ZGC, pauses do not depend on the heap size.

# What are strong, soft, weak and phantom references?
id: reference-types
subtopic: References
difficulty: 3
levels: mid, senior
keywords: softreference, weakreference, phantomreference, WeakHashMap, cleaner, referencequeue, reachable, finalize
sources: [java.lang.ref package (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/ref/package-summary.html) | [JEP 421: Deprecate Finalization for Removal](https://openjdk.org/jeps/421)
check: Soft references are for implementing memory-sensitive caches | Deprecate finalization for removal

## Answer
A strong reference is the normal kind and keeps the object alive as long as I hold it. A soft reference lets the collector remove the object when memory gets low. A weak reference does not keep the object alive at all, so it goes at the next collection that finds it. A phantom reference only tells me that an object is gone, so that I can clean up after it.

For soft references, Java promises only that they are cleared before an `OutOfMemoryError`. The exact time is up to the JVM, so I should not rely on it.

In daily work I mostly meet weak references, for example in `WeakHashMap`, which suits extra information about an object that somebody else owns. I do not use soft references for a cache, although some books suggest it, because they fill the heap first and are cleared when the service is already under pressure. A cache library with a fixed size and a time limit is easier to predict.

## Simple
Strong: I hold it tightly. Soft: take it if you need the space. Weak: take it whenever you like. Phantom: just tell me when it is gone.

## Example
`ThreadLocalMap` holds its `ThreadLocal` keys weakly but its values strongly. That is why a forgotten value can remain in a pool thread even after the key is gone.

## Alternatives
For caches, a library with a clear size and time limit is better than soft references. Soft references fill the heap first and are cleared under pressure, which is when the service can least afford it.

## Mistakes
- Saying that soft references are cleared only when memory is nearly full. Java gives no rule for the exact time.
- Using `finalize()` for cleanup. It is deprecated for removal. Use try-with-resources, with `Cleaner` as a safety net.

## Follow-ups
### What is a ReferenceQueue for?
The collector adds cleared references to it, so that a program can do the follow-up cleanup. `WeakHashMap` uses one to remove dead entries.
### How does a Cleaner work?
You register an object with a cleanup action. It runs some time after the object becomes unreachable. The action must not refer to the object itself, or the object would never become unreachable.
