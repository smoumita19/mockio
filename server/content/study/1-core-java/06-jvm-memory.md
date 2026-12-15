---
technology: Core Java
topic: JVM and memory management
checked: 2026-12-15
---
# What are the memory areas of the JVM?
id: jvm-memory-areas
subtopic: Memory areas
difficulty: 1
levels: junior, mid
keywords: heap, stack, metaspace, method area, program counter, thread, native, shared, frames
sources: [JVM Specification 21, 2.5: Run-time data areas](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-2.html#jvms-2.5) | [JEP 122: Remove the Permanent Generation](https://openjdk.org/jeps/122)
check: The Java Virtual Machine has a heap that is shared among all Java Virtual Machine threads | stores frames

## Answer
The JVM has memory that all threads share and memory that belongs to one thread. The heap is shared and holds all objects together with their fields. Metaspace is shared as well, holds the class data, and lies outside the heap. Each thread has its own stack, where every method call adds a frame with its local variables.

If a local variable refers to an object, the reference is on the stack and the object itself is on the heap. When one object refers to another through a field, that reference is on the heap too.

This helps me read errors. A `StackOverflowError` usually means recursion without an end, for example two entities that print each other in `toString`. An `OutOfMemoryError` for the heap points to too many objects, and one for Metaspace to too many generated classes or a class loader leak. In containers I also remember that Java needs more than the heap, so the heap must be smaller than the container limit.

## Simple
The stack is your own desk for the task you are doing now. The heap is the shared warehouse. The desk is cleared as soon as each task ends, and the warehouse is cleaned by the garbage collector.

## Internals
The real memory use of a Java process is more than the heap. Metaspace, thread stacks, the JIT's code cache, the garbage collector's own data and direct buffers are added. This matters when you set a container's memory limit.

## Mistakes
- Saying that Metaspace is part of the heap. It replaced PermGen in Java 8 and uses native memory.
- Saying that every reference is on the stack. Only local variables are. A reference in an object's field is on the heap, inside that object.
- Saying that static variables live on the stack. They belong to the class, and the objects they refer to are on the heap.

## Follow-ups
### Are objects always allocated on the heap?
In the language model, yes. The JIT can avoid the allocation when escape analysis proves that an object never leaves a method. It then keeps the fields in registers or on the stack.
### What limits Metaspace?
By default only the native memory of the machine. `-XX:MaxMetaspaceSize` sets a limit, which helps to find a class loader leak early.

# How does class loading work in Java?
id: class-loading
subtopic: Class loading
levels: mid, senior
keywords: bootstrap, platform, application, parent, delegation, linking, verification, initialization, ClassNotFoundException
sources: [ClassLoader API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/ClassLoader.html) | [JVM Specification 21, chapter 5](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-5.html)
check: uses a delegation model to search for classes and resources | the process of finding the binary representation of a class

## Answer
Java loads a class when it is needed for the first time. It then links the class, which means that it checks the bytecode, gives static fields their default values and connects references to other classes. Finally it initializes the class by running the static code once.

There are three standard class loaders, called bootstrap, platform and application, and each one asks its parent first. Because of this, `String` always comes from the JDK and nobody can replace it by accident.

I need this knowledge when I see `NoSuchMethodError` after an update. Usually two versions of a library are on the classpath and the wrong one is found first, which I check with `mvn dependency:tree`. Two similar errors are also worth knowing. `ClassNotFoundException` comes when code looks for a class by its name, while `NoClassDefFoundError` means that the class was there when we compiled but cannot be loaded now.

## Simple
Java opens a class file only when it needs it, checks it, and runs its static code once. A loader always asks its parent first: "do you already have this class?"

## Internals
At run time a class is identified by its name and its class loader. The same class loaded by two loaders counts as two types, which explains the odd message "`X` cannot be cast to `X`". Application servers and plugin systems use this to isolate applications from each other.

## Example
After a library upgrade, production fails with `NoSuchMethodError`. Two versions of the library are on the classpath, and the older one is found first. `mvn dependency:tree` shows where each comes from.

## Mistakes
- Treating `ClassNotFoundException` and `NoClassDefFoundError` as the same thing.

## Follow-ups
### What is the difference between ClassNotFoundException and NoClassDefFoundError?
`ClassNotFoundException` is a checked exception from loading by name, such as `Class.forName`. `NoClassDefFoundError` means that the class was there at compile time but could not be loaded at run time, sometimes because its static initializer had already failed.
### When is a class unloaded?
Only when its class loader becomes unreachable. Classes from the application class loader normally stay until the JVM exits.

# What does the JIT compiler do, and why does a Java service start slowly?
id: jit-warmup
subtopic: Execution
difficulty: 3
levels: mid, senior
keywords: interpreter, hot, tiered, inlining, profile, warm-up, c1, c2, deoptimization
sources: [Java Virtual Machine Guide 21: Technology overview](https://docs.oracle.com/en/java/javase/21/vm/java-virtual-machine-technology-overview.html) | [Java HotSpot performance enhancements (Java 21)](https://docs.oracle.com/en/java/javase/21/vm/java-hotspot-virtual-machine-performance-enhancements.html) | [JEP 483: Ahead-of-Time Class Loading and Linking](https://openjdk.org/jeps/483)
check: tiered compilation

## Answer
At first the JVM reads the bytecode step by step, which is slow. While it does that, it counts which methods run often and compiles those into fast machine code. This happens on two levels: C1 compiles quickly, and C2 compiles later but produces better code.

A new instance is therefore slow for its first requests, because classes are still being loaded and little is compiled yet. After a deployment the first requests may take seconds, while a minute later the same request takes milliseconds.

If all instances are replaced at once, users notice this. So I replace them one by one, and a pod becomes ready only after it has handled a few typical calls. If the start time itself is the problem, as with short functions, a GraalVM native image starts much faster, although the build takes longer and the top speed can be lower.

## Simple
A cook reads the recipe slowly the first few times. After many orders, the cook knows it by heart and gets fast. A new instance is a new cook.

## Internals
The most valuable optimization is inlining, because it opens the way for others, such as removing allocations. C2 also makes assumptions, for example that an interface call always reaches one class. If an assumption breaks, the JVM deoptimizes: it returns to the interpreter and compiles again later.

## Alternatives
- Class data sharing, and the AOT cache since Java 24, shorten startup and keep the normal JVM.
- GraalVM native images start in milliseconds and use less memory, but they build slowly, need configuration for reflection, and can have lower peak throughput.

## Mistakes
- Measuring performance with a loop and `System.nanoTime()`. The JIT can remove the code or still be warming up. JMH exists for this.

## Follow-ups
### Why can the first request after a deployment take seconds?
Classes are loaded on first use, connection pools may open, and everything runs in the interpreter. A readiness probe that runs a few typical calls first hides this from users.
### When would you choose a native image?
For short-lived processes such as command-line tools or functions that scale from zero. For a long-running service with steady load, the normal JVM is usually the better choice.

# A service crashes with OutOfMemoryError. How do you investigate?
id: oom-investigation
subtopic: Troubleshooting
difficulty: 3
levels: mid, senior
type: scenario
keywords: heap dump, HeapDumpOnOutOfMemoryError, MAT, dominator, retained, message, metaspace, OOMKilled, leak
sources: [Troubleshooting Guide 21: Memory leaks](https://docs.oracle.com/en/java/javase/21/troubleshoot/troubleshooting-memory-leaks.html) | [The java command (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html)
check: GC Overhead limit exceeded | -XX:+HeapDumpOnOutOfMemoryError

## Answer
First I read the message, because it says which memory is full: the heap, Metaspace, or no memory for a new thread. For a heap problem I need a heap dump, so production always runs with `-XX:+HeapDumpOnOutOfMemoryError`.

I open the dump in Eclipse MAT, look for the objects that hold the most memory, and check what keeps them alive. I also look at the memory graph. If the memory grows slowly and never comes down, it is probably a leak, while a sudden jump often comes from one big request or query.

A typical cause is an export that calls `findAll()`, which works for months until one customer has two million rows. The right fix is to read the rows in small parts, because more memory only delays the next crash. If Kubernetes reports `OOMKilled`, the problem is different: the whole process used more than the container allows, and there is no Java error at all.

## Simple
Find out which memory is full, take a picture of it (a heap dump), and see which object holds the most. Then ask who is still holding that object.

## Internals
If Kubernetes reports `OOMKilled`, the kernel stopped the process because the container went over its limit. There is no Java error and no dump. Then I look at native memory too: thread stacks, direct buffers and Metaspace, for example with Native Memory Tracking.

## Example
An export endpoint loads a whole table with `findAll()`. It works for months and fails when one customer reaches two million rows. The dump shows one `ArrayList` holding nearly all of the heap. The fix is to stream the rows in pages, not to raise the heap size.

## Code
```
-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps
jcmd <pid> GC.heap_dump /tmp/heap.hprof      # a dump from a running process
jcmd <pid> GC.class_histogram                # a quick look: objects per class
```

## Mistakes
- Raising `-Xmx` without finding the cause. It only delays the next crash.
- Taking a dump on a busy instance without first removing it from the load balancer. The JVM pauses while it writes.
- Sharing a dump freely. It contains customer data and secrets.

## Follow-ups
### What does "GC overhead limit exceeded" mean?
The JVM spends nearly all of its time in garbage collection and recovers almost nothing. The heap is effectively full, so the search is the same as for "Java heap space".
### What is the difference between shallow and retained size?
Shallow size is the object itself. Retained size is everything that would be freed if the object went away. A small map can retain gigabytes, so I sort by retained size.

# How can a Java program leak memory when it has a garbage collector?
id: java-memory-leaks
subtopic: Troubleshooting
levels: mid, senior
keywords: reachable, static, ThreadLocal, listener, cache, unbounded, reference, close, weak
sources: [Troubleshooting Guide 21: Memory leaks](https://docs.oracle.com/en/java/javase/21/troubleshoot/troubleshooting-memory-leaks.html) | [ThreadLocal API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/ThreadLocal.html)
check: unintentionally holding references to objects

## Answer
The garbage collector removes only objects that nobody can reach. A leak in Java therefore means that my program still holds a reference to something it no longer needs. Common causes are a static map used as a cache without a limit, listeners that are never removed, and `ThreadLocal` values left behind in a thread pool.

`ThreadLocal` is a good example, because a filter may store the current user and forget to remove it. The threads of the server live for weeks, so each one keeps its last user. Even worse, the next request on that thread may see the wrong user, which turns a leak into a security problem.

To tell a leak from normal use, I look at the memory right after a full collection. If this lowest value goes up day after day, something is leaking. I prevent it with a size limit for every cache and with cleanup in `finally`, whereas calling `System.gc()` does not help.

## Simple
The cleaner throws away only what nobody holds. If you keep holding a bag you do not need, the cleaner cannot take it.

## Example
A filter stores the current user in a `ThreadLocal` and never calls `remove()`. The server's threads live for weeks, so every thread keeps its last user object. Worse, the next request on that thread can see the previous user. That is a security bug as well as a leak.

## Code
```java
try {
    CurrentUser.set(user);
    chain.doFilter(request, response);
} finally {
    CurrentUser.clear();          // ThreadLocal.remove()
}
```

## Alternatives
`WeakHashMap` drops an entry when its key is no longer used elsewhere. It is rarely a good cache, because entries can disappear at any collection. A cache library with a size and time limit is clearer.

## Mistakes
- Calling `System.gc()` as a fix. It cannot free objects that are still referenced.
- Assuming that rising memory is always a leak. The heap normally grows until the next collection.

## Follow-ups
### How do you tell a leak from normal use?
I look at the heap size right after major collections. If that floor keeps rising under steady load, something is being retained.
### Why can an inner class leak its outer object?
A non-static inner class or an anonymous class can hold a hidden reference to the outer instance. If it is registered somewhere long-lived, the outer object stays alive too.

# How do you size the memory of a Java service in a container?
id: container-memory
subtopic: Configuration
difficulty: 3
levels: senior
type: scenario
keywords: MaxRAMPercentage, limit, non-heap, metaspace, stacks, Xmx, OOMKilled, direct buffers, cgroup
sources: [The java command (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html) | [Troubleshooting Guide 21: Native memory tracking](https://docs.oracle.com/en/java/javase/21/troubleshoot/diagnostic-tools.html)
check: -XX:MaxRAMPercentage | Native Memory Tracking

## Answer
The JVM sees the container's memory limit, but by default it uses only a quarter of it for the heap. I set `-XX:MaxRAMPercentage`, often between 60 and 75, and leave the rest for Metaspace, thread stacks, compiled code and buffers. Then I run a load test, measure the real use, and adjust.

A classic mistake is a container with a 1 GB limit and `-Xmx1g`. It works in tests, but under load the heap fills up and the rest needs memory too, so Kubernetes kills the pod without any Java error in the log. With about 650 MB for the heap, the same service runs well.

I prefer a percentage to a fixed `-Xmx`, because it still fits when somebody changes the container size. In Kubernetes I set the memory request equal to the limit, since the JVM does not give memory back easily. I also avoid a very low CPU limit, because it slows down garbage collection.

## Simple
The heap is not all the memory that Java needs. Give the heap about two thirds of the container and leave the rest free, or Kubernetes may kill the container.

## Example
A pod has a 1 GiB limit and `-Xmx1g`. The heap alone may fill the limit, so the kernel kills the pod under load with no Java error. With a heap of about 650 MiB, the same service runs steadily.

## Mistakes
- Setting the heap equal to the container limit.
- Giving very small CPU limits. With less than 2 CPUs or less than about 2 GB, the JVM before Java 27 picks the Serial collector, and throttling makes pauses longer.

## Follow-ups
### -Xmx or MaxRAMPercentage?
A percentage follows the container when the limit changes, so one image works for all sizes. A fixed `-Xmx` is more predictable for a service that has been measured carefully.
### Should -Xms equal -Xmx?
On a server, often yes. It avoids resizing pauses and shows missing memory at startup instead of at peak load.
