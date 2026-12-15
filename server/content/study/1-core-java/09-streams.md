---
technology: Core Java
topic: Streams and functional programming
checked: 2026-12-15
---
# How do streams work, and what does lazy evaluation mean?
id: streams-lazy
subtopic: Streams
difficulty: 1
levels: junior, mid
keywords: intermediate, terminal, pipeline, short-circuit, source, once, findFirst, lazy
sources: [java.util.stream package (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/package-summary.html)
check: Intermediate operations return a new stream. They are always lazy | the stream pipeline is considered consumed

## Answer
A stream has a source, steps in the middle such as `filter` and `map`, and one final operation such as `toList`. The middle steps are lazy, which means that they only describe the work. Nothing runs until the final operation starts, and a stream without one does nothing at all.

When it runs, each element goes through all the steps before the next one follows. This is why `findFirst` can stop early without looking at the whole list. The order of the steps matters as well. I filter before I sort, because `sorted` has to collect all elements before it can go on.

I can use a stream only once, and a second use throws an `IllegalStateException`. I also do not change other data inside `map` or `filter`, since that makes the code hard to follow and goes wrong in parallel streams. For very small loops over numbers a plain `for` loop can be faster, but usually I choose what is easier to read.

## Simple
The middle steps are a recipe. Nothing is cooked until somebody orders, and the order is the final operation.

## Code
```java
Optional<String> first = Stream.of("a", "bb", "ccc")
    .peek(s -> System.out.println("check " + s))
    .filter(s -> s.length() > 1)
    .findFirst();
// prints "check a" and "check bb"; "ccc" is never looked at
```

## Internals
Stateless operations such as `map` pass each element straight on. Stateful ones such as `sorted` and `distinct` have to remember elements, and `sorted` must see all of them before it passes on the first. So it pays to filter before you sort.

## Mistakes
- Forgetting the terminal operation, so nothing happens.
- Relying on `peek` for real work. The stream may skip it when it can compute the result without it.

## Follow-ups
### Are streams slower than loops?
For small collections of simple values, a loop can be somewhat faster. For most business code the difference does not matter. `IntStream` and similar types avoid the cost of boxing.
### What happens if you use a stream twice?
It throws `IllegalStateException`. If you need the pipeline twice, keep a `Supplier<Stream<T>>` or collect the result.

# What is the difference between map and flatMap?
id: map-vs-flatmap
subtopic: Streams
difficulty: 1
levels: junior, mid
type: comparison
keywords: one-to-one, one-to-many, flatten, nested, stream of streams, optional, mapMulti
sources: [Stream API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/Stream.html)
check: applying a one-to-many transformation to the elements of the stream, and then flattening the resulting elements into a new stream

## Answer
`map` turns each element into exactly one new element. `flatMap` turns each element into a stream and then joins all these streams into one. I use `flatMap` when every element contains a list, for example to get all items of all orders.

In code that is `orders.stream().flatMap(o -> o.getItems().stream())`. With `map` I would get a stream of lists instead of a stream of items. The function must return a stream and not a list, which is a common compile error.

The same idea appears in other classes. If `getAddress()` returns an `Optional`, then `map` gives me an `Optional<Optional<Address>>`, while `flatMap` gives me an `Optional<Address>`. In `CompletableFuture`, `thenApply` is like `map` and `thenCompose` is like `flatMap`. Once I understand one of them, I understand all of them.

## Simple
`map`: one box in, one box out. `flatMap`: open all the boxes and put everything on one table.

## Code
```java
List<String> skus = orders.stream()
    .flatMap(order -> order.items().stream())
    .map(Item::sku)
    .distinct()
    .toList();

Optional<String> city = findUser(id)
    .flatMap(User::address)      // returns Optional<Address>
    .map(Address::city);
```

## Alternatives
`mapMulti`, added in Java 16, pushes results to a consumer. It avoids creating a small stream for every element, which helps when most elements give no result or only one.

## Mistakes
- Returning a list from the `flatMap` function. It must return a stream, so the code does not compile.

## Follow-ups
### How do you flatten a List of Lists?
`lists.stream().flatMap(List::stream).toList()`.
### Is flatMap lazy?
Yes. Since Java 10, a short-circuiting operation such as `findFirst` also stops inside the inner stream.

# How do you group and aggregate data with streams?
id: grouping-by
subtopic: Collectors
levels: mid
type: scenario
keywords: groupingBy, counting, summingInt, mapping, toMap, merge function, downstream, partitioningBy
sources: [Collectors API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/Collectors.html)
check: If the mapped keys contain duplicates (according to Object.equals(Object)), an IllegalStateException is thrown

## Answer
I use `Collectors.groupingBy`, where I say first how to group and then what to do inside each group. The total per customer, for example, is `groupingBy(Order::customerId, summingInt(Order::amount))`. If I want only one value per key, I use `toMap` and say what should happen with duplicate keys, because otherwise a duplicate throws an exception.

Two details surprise people. The result is a `HashMap`, so it does not keep the order, and I pass `LinkedHashMap::new` or `TreeMap::new` if I need one. And `toMap` throws a `NullPointerException` when a value is null.

If there are only two groups, such as paid and not paid, I use `partitioningBy`, which always returns both groups even when one is empty. When the data comes from a database, I usually let SQL do the grouping, because then far fewer rows are sent to the application.

## Simple
Sort the receipts into one pile per customer, and then count or add up each pile.

## Code
```java
Map<String, BigDecimal> revenueByCountry = orders.stream()
    .collect(groupingBy(Order::country,
             TreeMap::new,
             reducing(BigDecimal.ZERO, Order::total, BigDecimal::add)));

Map<String, Order> latest = orders.stream()
    .collect(toMap(Order::customerId, o -> o,
             BinaryOperator.maxBy(comparing(Order::createdAt))));
```

## Mistakes
- `toMap` with a null value throws `NullPointerException`, even though `HashMap` allows null values.
- Expecting the result to keep the input order. `groupingBy` returns a `HashMap` unless you pass a map factory such as `LinkedHashMap::new`.

## Follow-ups
### What is partitioningBy?
It splits elements by a condition into a map with the keys true and false. Both keys are always present, even when a group is empty.
### How would you find the three largest orders per customer?
Group by customer, and use `collectingAndThen(toList(), ...)` to sort each group and keep three. For large data, a SQL window function is the better tool.

# When would you use a parallel stream?
id: parallel-streams
subtopic: Streams
difficulty: 3
levels: mid, senior
keywords: common pool, cpu, fork/join, blocking, splittable, side effects, measure, associative
sources: [java.util.stream package (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/package-summary.html) | [ForkJoinPool API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ForkJoinPool.html)
check: Side-effects in behavioral parameters to stream operations are, in general, discouraged | commonPool

## Answer
I rarely use one in a web service. A parallel stream helps when there is a lot of calculation, when the data is easy to split, such as an array, and when the elements do not depend on each other.

The main problem is that all parallel streams normally share one small thread pool with about one thread per core. If I make a remote call inside a parallel stream, it looks fast on my computer, but in production a hundred requests compete for the same few threads and everybody waits. For remote calls I use virtual threads or my own pool instead.

There are two more traps. Adding to a normal `ArrayList` inside `forEach` loses elements, so I use `toList()`. The order is also not kept with `forEach`, only with `forEachOrdered`. Because of all this, I use a parallel stream only after I have measured that it is really faster.

## Simple
Ten people peel potatoes faster than one, but only if there are many potatoes. For three potatoes, sharing out the work takes longer than peeling.

## Example
A request handler calls a remote API inside `parallelStream()`. It looks fast in development. In production, a hundred simultaneous requests share a handful of common-pool threads, and everything queues up. Virtual threads or an own executor is the right tool for I/O.

## Mistakes
- Adding to a plain `ArrayList` inside `forEach` on a parallel stream. Elements get lost. Use `toList()` or a collector.
- Expecting order from `forEach`. Use `forEachOrdered`, at the cost of some speed.

## Follow-ups
### Why does LinkedList perform badly here?
It cannot be split in the middle without walking through it, so dividing the work costs as much as doing it.
### What must hold for a reduce function?
It must be associative and the identity value must be neutral, because the parts are combined in an unpredictable grouping. Subtraction, for example, gives wrong results.

# How should Optional be used, and what should you avoid?
id: optional-usage
subtopic: Optional
levels: junior, mid
keywords: return type, orElseGet, orElse, orElseThrow, field, parameter, null, isPresent, map
sources: [Optional API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Optional.html)
check: Optional is primarily intended for use as a method return type where there is a clear need to represent "no result,"

## Answer
I use `Optional` as a return type when "nothing found" is a normal result, such as finding a user by email. The type itself then reminds the caller to think about the empty case. I do not use it for fields, method parameters or lists, since an empty list already says "nothing".

To work with it, I use `map`, `filter` and `orElseThrow` instead of `isPresent` followed by `get`. In a service I often write `repository.findById(id).orElseThrow(() -> new OrderNotFoundException(id))`, which is short and clear.

Interviewers like to ask about `orElse` and `orElseGet`. The value in `orElse(createDefault())` is always created, even when it is not needed, while `orElseGet` creates it only when the `Optional` is empty. That matters if creating it means a database call. Finally, a method that returns `Optional` must never return null, because then the caller has the old problem again.

## Simple
`Optional` is a box that may be empty. The type itself warns you: look inside before you use it.

## Code
```java
User user = users.findByEmail(email)
    .orElseThrow(() -> new UserNotFoundException(email));

String name = findNickname(id)
    .orElseGet(() -> generateNickname(id));   // runs only when the value is missing
```

## Mistakes
- Using `orElse(createDefault())`. The argument is always evaluated, even when a value is present.
- Returning null from a method whose return type is `Optional`.

## Follow-ups
### What is the difference between of and ofNullable?
`Optional.of(null)` throws `NullPointerException`. `ofNullable(null)` gives an empty `Optional`.
### Is Optional serializable?
No. This is one more reason not to use it as a field, for example in an entity or a session object.

# What is a functional interface, and why must captured variables be effectively final?
id: functional-interfaces
subtopic: Lambdas
levels: junior, mid
keywords: single abstract method, lambda, Function, Predicate, Supplier, Consumer, effectively final, capture, copy
sources: [java.util.function package (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/function/package-summary.html) | [JLS 21, 15.27: Lambda expressions](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.27)
check: functional interfaces provide target types for lambda expressions and method references | effectively final

## Answer
A functional interface has exactly one abstract method, so I can write its implementation as a lambda. Common ones are `Function`, `Predicate`, `Supplier` and `Consumer`. The annotation `@FunctionalInterface` is optional and only makes the compiler complain if somebody adds a second abstract method.

When a lambda uses a local variable, it gets a copy of the value, and it may run later or in another thread. If the variable could still change, that copy would be out of date. Java therefore allows only variables that never change after they are set, which is called effectively final.

Some people get around this rule with an array of one element or an `AtomicInteger`. It compiles, but now the lambda changes shared data, which is hard to follow and risky with several threads. If I need a sum, I use `sum()` or a collector, and where it is easy to read, I use a method reference such as `Order::getId`.

## Simple
The lambda takes a photo of the variable. Java does not let you change the variable afterwards, because then the photo would be wrong.

## Code
```java
int count = 0;
items.forEach(i -> count++);                 // does not compile

long active = items.stream().filter(Item::isActive).count();   // say what you want instead
```

## Internals
A lambda is compiled to a private method and an `invokedynamic` call that creates the object at run time. It is not just a short form of an anonymous class: there is no extra class file, and `this` refers to the enclosing object.

## Mistakes
- Working around the rule with a one-element array or an `AtomicInteger` in a stream. It compiles, but it hides shared mutable state.

## Follow-ups
### What does @FunctionalInterface do?
It is optional. It makes the compiler report an error if the interface does not have exactly one abstract method.
### What kinds of method references exist?
Four: static (`Integer::parseInt`), on a particular object (`log::info`), on any object of a type (`String::length`), and constructor (`ArrayList::new`).
