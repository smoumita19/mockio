---
technology: Core Java
topic: Multithreading and concurrency
checked: 2026-12-15
---
# What does volatile do, and when is it not enough?
id: volatile
subtopic: Memory model
levels: mid, senior
keywords: visibility, happens-before, atomic, ordering, count++, AtomicInteger, flag, reorder
sources: [JLS 21, chapter 17: Threads and locks](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html) | [java.util.concurrent package](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/package-summary.html)
check: A write to a volatile field happens-before every subsequent read of that same field

## Answer
`volatile` makes sure that other threads see a change. When one thread writes a volatile field, a thread that reads it afterwards sees the new value, and also everything that was written before it. What it does not do is turn several steps into one. `count++` reads, adds and writes, so two threads can still lose an update.

It is the right tool for a simple flag. A worker may run `while (!stopped)`, and if `stopped` is a normal field, the worker might never see the change and run forever. The second well-known use is a singleton with double-checked locking, where another thread could otherwise get an object that is not completely built.

For a counter I use `AtomicInteger`, or a lock if several values must change together. A volatile array is a small trap, because only the reference to the array is volatile and not its elements.

## Simple
Without `volatile`, each thread may work from its own note of the value. `volatile` makes everybody look at the shared board. It does not stop two people from updating the board at the same moment.

## Internals
The Java Memory Model lets the compiler and CPU reorder or cache ordinary reads and writes as long as a single thread cannot notice. A happens-before relationship limits this across threads. A volatile write and read create one, and so do releasing and acquiring the same lock, and starting or joining a thread.

## Code
```java
private volatile boolean running = true;

public void run() {
    while (running) { poll(); }      // without volatile, this loop may never stop
}
public void stop() { running = false; }
```

## Mistakes
- Saying that `volatile` is a lighter `synchronized`. It gives no mutual exclusion.
- Declaring an array or a map volatile and expecting its elements to be covered. Only the reference is.

## Follow-ups
### Why does double-checked locking need volatile?
Without it, another thread may see the reference before the constructor's writes, and use a half-built object. A static holder class or an enum is simpler for a singleton.
### Does synchronized also give visibility?
Yes. Unlocking a monitor happens-before every later lock on the same monitor. It gives visibility and mutual exclusion.

# synchronized or ReentrantLock: how do you choose?
id: synchronized-vs-reentrantlock
subtopic: Locks
levels: mid, senior
type: comparison
keywords: tryLock, timeout, interruptible, fair, condition, unlock, finally, monitor
sources: [ReentrantLock API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/locks/ReentrantLock.html) | [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491)
check: but with extended capabilities | virtual threads

## Answer
Both let only one thread in at a time, and both make its changes visible to the next thread. I use `synchronized` by default, because it is short and always releases the lock.

I choose `ReentrantLock` when I need something more, such as giving up after a timeout, interrupting a thread that waits, or letting the longest-waiting thread go first. For example, if a thread cannot get the lock within two seconds, I may prefer to answer "please try again" instead of blocking the user. `tryLock` can do that, but `synchronized` cannot. The price is that I must call `unlock()` in a `finally` block myself.

In Java 21 there was one more reason, because a virtual thread that waited inside `synchronized` also blocked the real thread below it. That has been fixed since Java 24. Before I choose any lock, though, I ask whether I can avoid shared data, for example with immutable objects.

## Simple
`synchronized` is a door that locks and unlocks by itself. `ReentrantLock` is a door with your own key: you can do more with it, but you must not forget to unlock.

## Code
```java
if (!lock.tryLock(200, TimeUnit.MILLISECONDS)) {
    throw new BusyException("Stock is being updated, please try again");
}
try {
    updateStock();
} finally {
    lock.unlock();
}
```

## Internals
With virtual threads in Java 21 to 23, blocking inside `synchronized` pinned the carrier thread, so libraries moved to `ReentrantLock`. Java 24 removed that limitation for `synchronized` (JEP 491).

## Alternatives
- `ReadWriteLock`, when reads are long and far more common than writes.
- `StampedLock`, for optimistic reads. It is fast but easy to misuse, and it is not reentrant.
- No lock at all: immutable data, a concurrent collection, or one thread that owns the state.

## Mistakes
- Calling `lock()` inside the `try`. If it fails, `finally` unlocks a lock that you do not hold.
- Synchronizing on a `String` literal or a boxed number. Unrelated code may share the same object.

## Follow-ups
### What does reentrant mean?
A thread that already holds the lock can take it again without blocking itself. It must release it the same number of times.
### What does a fair lock cost?
It serves threads roughly in order of arrival, which prevents starvation but lowers throughput. That is why unfair is the default.

# How does a ThreadPoolExecutor work, and how do you size it?
id: thread-pool-executor
subtopic: Executors
difficulty: 3
levels: mid, senior
keywords: core, maximum, queue, bounded, reject, CallerRunsPolicy, cpu-bound, i/o, wait
sources: [ThreadPoolExecutor API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ThreadPoolExecutor.html)
check: a new thread will be created to handle the request only if the queue is full

## Answer
Each new task first starts a new thread until the core size is reached. After that, tasks wait in the queue, and only when the queue is full does the pool add more threads, up to the maximum. If that is full too, the task is rejected.

For work that uses the CPU, I plan about one thread per core. For work that mostly waits, such as database calls, I use more, but never more than the system behind it can handle. If a service has 200 threads and only 10 database connections, 190 threads can do nothing but wait.

A common trap is `Executors.newFixedThreadPool`, because its queue has no limit and can grow until the memory is full. I therefore create the pool myself, with a queue limit and a clear rule for rejected tasks, such as `CallerRunsPolicy`, which slows the sender down. I also use separate pools, so that one slow service cannot block everything.

## Simple
A shop has a few regular cashiers. When they are busy, customers queue. Extra cashiers come only when the queue is full. After that, new customers are turned away.

## Internals
With an unbounded `LinkedBlockingQueue`, the queue is never full, so the maximum size has no effect. `Executors.newFixedThreadPool` works this way: under overload the queue grows until memory runs out. `newCachedThreadPool` has the opposite problem, because the number of threads has no limit.

## Code
```java
var pool = new ThreadPoolExecutor(
    10, 20, 60, TimeUnit.SECONDS,
    new ArrayBlockingQueue<>(200),
    new ThreadPoolExecutor.CallerRunsPolicy());   // slows the caller down: simple back-pressure
```

## Example
A service has 200 worker threads and 10 database connections. 190 threads can only wait for a connection. The real limit is the scarcest resource, so more threads do not help.

## Alternatives
Virtual threads (Java 21) remove the need to size a pool for blocking I/O. You then limit access to the scarce resource with a `Semaphore`.

## Mistakes
- Thinking that the pool grows to its maximum before it uses the queue.
- Using one shared pool for everything. A slow dependency then blocks unrelated work.

## Follow-ups
### What happens to an exception thrown in a task?
With `execute`, it reaches the thread's uncaught exception handler. With `submit`, it is stored in the `Future` and stays silent until someone calls `get()`.
### How do you shut a pool down properly?
Call `shutdown()`, wait with `awaitTermination`, and then call `shutdownNow()` for what remains. Since Java 19, `ExecutorService` is also `AutoCloseable`, and `close()` waits for the tasks.

# How do you combine several remote calls with CompletableFuture?
id: completable-future
subtopic: Async
difficulty: 3
levels: mid, senior
type: scenario
keywords: supplyAsync, thenCombine, allOf, executor, timeout, exceptionally, common pool, thenCompose
sources: [CompletableFuture API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/CompletableFuture.html)
check: are performed using the ForkJoinPool.commonPool()

## Answer
I start the calls at the same time with `supplyAsync` and join the results with `thenCombine` or `allOf`. The total time is then about that of the slowest call, not the sum of all calls. I pass my own thread pool, because the default one is small and shared with other code.

Each call also gets a timeout with `orTimeout`, and I decide what happens when it fails: either the whole request fails, or I continue with a default value. `orTimeout` only ends my waiting while the work itself goes on, so the HTTP client needs its own timeout as well.

One common mistake is to call `join()` directly after each `supplyAsync`, because the calls then run one after the other and nothing gets faster. It is also easy to forget that the trace ID and the logged-in user do not move to the other thread by themselves. Since Java 21 I consider virtual threads too, because simple blocking code is easier to read and debug.

## Simple
Order the pizza, the drinks and the dessert at the same time. You wait only for the slowest one, not for all three one after the other.

## Code
```java
var profile = supplyAsync(() -> profiles.get(id), io).orTimeout(800, MILLISECONDS);
var offers  = supplyAsync(() -> offerClient.forUser(id), io)
                .completeOnTimeout(List.of(), 300, MILLISECONDS)   // optional data
                .exceptionally(e -> List.of());

return profile.thenCombine(offers, HomePage::new).join();
```

## Internals
`thenApply` transforms a result, and `thenCompose` chains a second asynchronous call without nesting futures. Without the `Async` suffix, a step runs in the thread that completed the previous one, or in the calling thread if the result is already there.

## Alternatives
- Virtual threads with ordinary blocking code: easier to read and debug.
- Structured concurrency (still a preview API): cancels the other tasks when one fails.
- A reactive pipeline, when the whole application is already reactive.

## Mistakes
- Calling `join()` right after each `supplyAsync`. The calls then run one after the other.
- Expecting `orTimeout` to stop the task. The future fails, but the work keeps running, so the HTTP client needs its own timeout.
- Losing the request context or the logging MDC, because `ThreadLocal` values do not follow to other threads.

## Follow-ups
### What is the difference between get() and join()?
`get()` throws checked exceptions, and `join()` throws the unchecked `CompletionException`, which is easier in lambdas.
### How do exceptions travel through the chain?
The later normal steps are skipped, and the future completes exceptionally. `exceptionally` or `handle` can turn the failure back into a value.

# What is a deadlock, and how do you find and prevent one?
id: deadlock
subtopic: Locks
levels: mid, senior
type: scenario
keywords: lock order, circular, thread dump, jstack, jcmd, timeout, tryLock, hold
sources: [Java Tutorials: Deadlock](https://docs.oracle.com/javase/tutorial/essential/concurrency/deadlock.html) | [Troubleshooting Guide 21: Hangs and loops](https://docs.oracle.com/en/java/javase/21/troubleshoot/troubleshoot-process-hangs-loops.html)
check: two or more threads are blocked forever, waiting for each other | thread dump

## Answer
In a deadlock, two threads each hold a lock that the other one needs, so both wait forever. The classic example is a money transfer in which thread 1 locks account A and wants B, while thread 2 locks B and wants A.

To find it, I take a thread dump with `jcmd <pid> Thread.print`. The JVM writes "Found one Java-level deadlock" and shows both threads with their locks. From outside it looks strange, because the service hangs although the CPU does almost nothing.

To prevent it, all code should take the locks in the same order and hold them only for a short time. In the transfer example, both threads lock the account with the smaller ID first, and the problem is gone. Where I cannot control the order, I use `tryLock` with a timeout. Databases have deadlocks as well. There the database stops one of the transactions, so my code must be ready to run it again.

## Simple
Two people need a pen and paper. One holds the pen, the other holds the paper, and neither lets go. If both always take the pen first, it cannot happen.

## Example
A transfer locks the source account and then the target. Two transfers in opposite directions at the same moment block each other. Locking the account with the smaller ID first removes the cycle.

## Code
```java
void transfer(Account a, Account b, Money amount) {
    Account first  = a.id() < b.id() ? a : b;
    Account second = first == a ? b : a;
    synchronized (first) {
        synchronized (second) { a.withdraw(amount); b.deposit(amount); }
    }
}
```

## Mistakes
- Forgetting that databases deadlock as well. The database cancels one transaction, so the application must be ready to retry it.
- Assuming that no CPU use means no problem. A deadlocked service looks idle.

## Follow-ups
### What are the four conditions for a deadlock?
Mutual exclusion, hold and wait, no preemption, and circular wait. Breaking any one is enough, and a fixed lock order breaks the last one.
### What is the difference between a deadlock and a livelock?
In a deadlock the threads are blocked. In a livelock they keep running and reacting to each other but make no progress, for example when both retry at the same time. A random delay helps.

# How do atomic classes work without locks?
id: atomics-cas
subtopic: Atomics
difficulty: 3
levels: mid, senior
keywords: compare-and-set, cas, retry, LongAdder, contention, aba, lock-free, AtomicReference
sources: [java.util.concurrent.atomic package (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/atomic/package-summary.html) | [LongAdder API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/atomic/LongAdder.html)
check: lock-free thread-safe programming on single variables | under high contention, expected throughput of this class is significantly higher

## Answer
Atomic classes use compare-and-set, or CAS, which the CPU supports directly. It means "write the new value only if the current value is still the one I read". If another thread was faster, the write fails, and I read again and retry. No thread has to wait for a lock, so this is fast as long as few threads compete.

With many threads, a lot of those retries are wasted. For a counter that many threads update, I use `LongAdder`, which splits the count into several parts and adds them up when I read it.

A typical mistake is to call `get()` and then `set()`. Each call is atomic, but the two together are not, so I use `incrementAndGet`, `updateAndGet` or `compareAndSet`. An atomic also protects only one value. If two fields must change together, I need a lock, or I put both into one immutable object and swap it with an `AtomicReference`.

## Simple
"Change 5 to 6, but only if it is still 5." If somebody else changed it first, look again and retry.

## Code
```java
AtomicInteger used = new AtomicInteger();

boolean tryAcquire(int limit) {
    int current;
    do {
        current = used.get();
        if (current >= limit) return false;
    } while (!used.compareAndSet(current, current + 1));
    return true;
}
```

## Mistakes
- Calling `get()` and then `set()` on an atomic. The pair is not atomic. Use `updateAndGet` or `compareAndSet`.
- Passing a function with side effects to `updateAndGet`. It may run more than once.

## Follow-ups
### What is the ABA problem?
A value changes from A to B and back to A, so compare-and-set succeeds although something happened in between. `AtomicStampedReference` adds a version number to detect it.
### When is a lock better than an atomic?
When several fields have to change together. One alternative is to keep them in an immutable object and swap it through an `AtomicReference`.

# What are virtual threads, and when do they help?
id: virtual-threads
subtopic: Virtual threads
difficulty: 3
levels: mid, senior
keywords: carrier, blocking, i/o, platform thread, unmount, pinning, semaphore, throughput, pool
sources: [JEP 444: Virtual Threads](https://openjdk.org/jeps/444) | [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491)
check: virtual threads are cheap and plentiful, and thus should never be pooled | This will eliminate nearly all cases of virtual threads being pinned to platform threads

## Answer
Virtual threads are very light threads that the JVM manages instead of the operating system, and they are final since Java 21. When one waits for the network or the database, the real thread below it is free to run another one. A service can therefore handle thousands of waiting requests with simple blocking code.

They do not make a single request faster, and they do not help with heavy calculations. The systems behind the service stay a limit too: with 20 database connections, only 20 requests can use the database at once.

In Spring Boot I turn them on with `spring.threads.virtual.enabled=true` and then check what the next limit is. I do not put virtual threads into a pool. Instead I create one for each task and protect a scarce resource with a `Semaphore`. I am also careful with big objects in a `ThreadLocal`, because there can now be very many threads.

## Simple
A waiter does not stand at your table while the kitchen cooks. The waiter serves other tables and comes back. So a few waiters can serve many guests.

## Code
```java
try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
    List<Future<Price>> prices = shops.stream()
        .map(shop -> executor.submit(() -> shop.price(sku)))
        .toList();
}   // close() waits for all tasks
```

## Internals
Virtual threads run on a small pool of carrier threads, about one per core. A virtual thread is pinned when it cannot leave its carrier. In Java 21 to 23 this happened when it blocked inside `synchronized`. Java 24 fixed that, and native calls are the main remaining case.

## Example
In Spring Boot 3.2 and later on Java 21, `spring.threads.virtual.enabled=true` makes the web server handle requests on virtual threads. The next bottleneck is then usually the connection pool, because thousands of requests now compete for the same few connections.

## Mistakes
- Putting virtual threads in a pool. Create one per task, and limit a scarce resource with a `Semaphore`.
- Keeping large objects in `ThreadLocal`. With a million threads there are a million copies.

## Follow-ups
### Do virtual threads replace reactive programming?
For most request-and-response services they give similar scalability with much simpler code. Reactive streams still help with streaming data and back-pressure.
### How do you detect pinning?
With the Java Flight Recorder event `jdk.VirtualThreadPinned`.

# What is ThreadLocal used for, and what can go wrong?
id: threadlocal
subtopic: Thread state
levels: mid, senior
keywords: per thread, remove, pool, leak, context, SecurityContext, MDC, scoped value
sources: [ThreadLocal API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/ThreadLocal.html) | [JEP 506: Scoped Values](https://openjdk.org/jeps/506)
check: each thread that accesses one (via its get or set method) has its own, independently initialized copy of the variable | Scoped values

## Answer
A `ThreadLocal` gives each thread its own copy of a value. Frameworks use it to carry information through a request without passing it to every method, and Spring does this for the transaction and the logged-in user.

Two things can go wrong. In a thread pool the threads are reused, so a value that I do not remove can show up in the next request. And if the work moves to another thread, the value is missing there. A typical sign is that the log lines of an `@Async` method have no trace ID.

In my own code I always call `remove()` in a `finally` block. For `@Async`, Spring lets me add a `TaskDecorator` that copies the context before the task and clears it afterwards. If I can simply pass the value as a parameter, I prefer that, because it is easier to see and to test.

## Simple
Each thread has its own locker. If you do not empty it, the next person who gets the locker finds your things.

## Example
Log lines from an `@Async` method have no trace ID, because the MDC belongs to the request thread. A `TaskDecorator` can copy the context into the worker thread and clear it afterwards.

## Alternatives
- Pass the value as a parameter. It is explicit and easy to test.
- Scoped values, final since Java 25: immutable, limited to a block of code, and cheap with virtual threads.

## Mistakes
- Forgetting `remove()` in `finally`.
- Using it to hide dependencies that should be method parameters.

## Follow-ups
### What does InheritableThreadLocal do?
It copies the parent's value when a child thread is created. In a pool the threads were created long before, so the copy is stale or missing.
### Why does Spring's @Transactional not reach a new thread?
The connection is bound to the current thread through a `ThreadLocal`. Another thread has no transaction, so it uses its own connection.

# What is the difference between Runnable, Callable and Future, and between start() and run()?
id: runnable-callable
subtopic: Threads and tasks
difficulty: 1
levels: junior, mid
type: comparison
keywords: result, checked exception, submit, get, executor, new thread, start, run, cancel
sources: [Callable API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/Callable.html)
check: does not return a result and cannot throw a checked exception

## Answer
A `Runnable` is a task without a result, and it cannot throw a checked exception. A `Callable` returns a result and can throw one. When I submit a `Callable` to an `ExecutorService`, I get a `Future`, which is a kind of ticket for a result that comes later. `future.get()` waits until the task is done. If the task failed, `get` throws an `ExecutionException` with the real error as its cause.

The second part of the question is a classic trap. `start()` creates a new thread, and that thread calls `run()`. If I call `run()` directly, there is no new thread, and the code runs in my current thread like any other method. The program still works, only not in parallel, so the mistake is easy to miss. I also cannot start the same thread twice, because that throws an `IllegalThreadStateException`.

In a project I use a pool instead of `new Thread()`, because it reuses threads and limits how many there are. I call `get` with a timeout, so that my thread does not wait forever. If I never look at the `Future`, an error in the task is silently lost. For joining several results, `CompletableFuture` is more comfortable.

## Simple
`Runnable`: "do this, I do not need an answer." `Callable`: "do this and bring me the answer." The `Future` is the ticket with which you collect the answer later.

## Mistakes
- Calling `run()` in place of `start()`.
- Submitting all tasks and calling `get()` after each one. Then nothing runs in parallel.

## Follow-ups
### What does future.cancel(true) do?
It interrupts the thread. The task stops only if it reacts to the interrupt, for example in `sleep` or in its own check of the flag.
### Why implement Runnable and not extend Thread?
The task and the thread stay separate. The same task can run in a pool, and the class can still extend something else.

# How do wait(), notify() and notifyAll() work, and how is sleep() different?
id: wait-notify
subtopic: Coordination
difficulty: 2
levels: mid, senior
type: comparison
keywords: monitor, synchronized, release, lock, while loop, spurious wakeup, sleep, IllegalMonitorStateException, condition
sources: [Object API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Object.html)
check: spurious wakeup

## Answer
With `wait()`, a thread says: "I cannot go on now, wake me up when something changes." It must hold the lock of the object, so the call is inside a `synchronized` block, and otherwise I get an `IllegalMonitorStateException`. While it waits, it gives the lock back, so that another thread can come in and change the data. `notify()` wakes one waiting thread and `notifyAll()` wakes all of them, but each still needs the lock before it can go on.

`sleep()` is different, because it only pauses the thread for some time. It needs no lock, and it does not release one either. If I sleep inside a `synchronized` block, all the others have to wait too.

Two rules keep this safe. I always call `wait()` inside a `while` loop that checks the condition, because a thread can wake up for no reason or find that somebody else was faster. And I prefer `notifyAll()`, since `notify()` can wake the wrong thread, after which everybody sleeps. In real projects I almost never write this myself, because `BlockingQueue`, `CountDownLatch` and `Semaphore` do the same job with fewer ways to make mistakes.

## Simple
`wait()`: you leave the room, so that somebody else can use it, and you wait outside for a call. `sleep()`: you fall asleep inside the room, with the door locked.

## Mistakes
- Checking the condition with `if` and not with `while`.
- Calling `wait()` on one object while holding the lock of another one.

## Follow-ups
### Why are these methods in Object and not in Thread?
Because every object in Java can be a lock, and the threads wait on that lock.
### What is the modern version?
`ReentrantLock` with a `Condition`. It has `await` and `signal`, and one lock can have several conditions, for example "not full" and "not empty".

# What is the difference between CountDownLatch, CyclicBarrier and Semaphore?
id: latch-barrier-semaphore
subtopic: Coordination
difficulty: 2
levels: mid, senior
type: comparison
keywords: count, await, reset, reuse, permits, acquire, release, wait for others, limit
sources: [CountDownLatch API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/CountDownLatch.html) | [CyclicBarrier API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/CyclicBarrier.html)
check: the count cannot be reset | it can be re-used after the waiting threads are released

## Answer
All three coordinate threads, but in different ways. A `CountDownLatch` lets threads wait until something has happened a number of times. Each finished task calls `countDown()`, and the main thread waits in `await()` until the count is 0. It works only once, because the count cannot be reset.

A `CyclicBarrier` lets a group of threads wait for each other. When the last one calls `await()`, all go on together, and the barrier can be used again for the next round. A `Semaphore` limits how many threads can do something at the same time: `acquire()` takes a permit or waits for one, and `release()` gives it back.

I use the semaphore the most, for example to allow only 20 calls to a slow partner at once. With virtual threads this is the normal way to protect a limited resource. A latch is mainly useful in tests, where many threads should start at the same moment. In all cases I release in `finally`, because one error would otherwise take a permit away forever, and I wait with a timeout, so that a missing `countDown()` does not block the program.

## Simple
Latch: the race starts when all the lights are out. Barrier: the group goes on when everybody has arrived. Semaphore: a car park with 20 places.

## Code
```java
Semaphore places = new Semaphore(20);

Response callPartner(Request r) throws InterruptedException {
    if (!places.tryAcquire(2, TimeUnit.SECONDS)) throw new IllegalStateException("Partner is busy");
    try {
        return client.send(r);
    } finally {
        places.release();
    }
}
```

## Mistakes
- Calling `countDown()` only when the task succeeds. If it fails, the others wait forever.
- Calling `release()` although `acquire()` failed. Then there are more permits than planned.

## Follow-ups
### What is the difference between a latch and thread.join()?
`join` waits for the end of one thread. A latch counts events, so it also works with a pool, where the threads do not end.
### Is a Semaphore with one permit the same as a lock?
Almost. But a semaphore has no owner. Another thread may release it, and the same thread cannot take it twice.

# Two requests change the same account balance at the same time. How do you prevent a wrong result?
id: race-condition-balance
subtopic: Race conditions
difficulty: 3
levels: mid, senior
type: scenario
keywords: race condition, lost update, atomic, lock, version, FOR UPDATE, several instances, constraint, UPDATE
sources: [AtomicLong API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/atomic/AtomicLong.html) | [PostgreSQL: Explicit locking](https://www.postgresql.org/docs/current/explicit-locking.html)
check: Atomically adds the given value to the current value | FOR UPDATE

## Answer
This is a race condition, and the danger is the gap between reading and writing. Both requests read 100. One takes 30 and writes 70, the other takes 50 and writes 50. The result is 50 although it should be 20, because the second write wiped out the first.

How I fix it depends on where the balance is stored. For a value in memory, a lock around all three steps or an atomic class is enough. An account, however, is in a database, and the service runs on several instances. `synchronized` works only inside one JVM, so the protection has to be in the database.

There are three good ways. The simplest is one statement, `UPDATE account SET balance = balance - ? WHERE id = ? AND balance >= ?`, after which I check that one row was changed. If the rules are more complex, I use optimistic locking with a `@Version` column, so that the second request gets an error and tries again. If there are many conflicts on the same account, I lock the row with `SELECT ... FOR UPDATE`.

I also put a constraint on the table, so that the balance can never go below zero. For money I save every booking as its own row as well, because then we can always check the sum.

## Simple
Two people read the same number on a board, both calculate, and both write their own result. The second one wipes out the first. So either only one person may come to the board at a time, or they check that the number is still the same before they write.

## Mistakes
- Using `synchronized` in a service that runs on several instances.
- Believing that `@Transactional` alone solves it. With read committed, it does not.

## Follow-ups
### How do you transfer money between two accounts without a deadlock?
Both updates are in one transaction, and I always lock the account with the smaller ID first.
### How do you test this?
A test starts many threads at the same time against a real database and checks the final balance. A `CountDownLatch` helps them to start together.
