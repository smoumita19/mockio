---
technology: Core Java
topic: Modern Java features
checked: 2026-12-15
---
# What are records, and when should you not use them?
id: records
subtopic: Records
levels: mid
keywords: immutable, components, accessor, equals, compact constructor, entity, dto, final, shallow
sources: [JEP 395: Records](https://openjdk.org/jeps/395)
check: transparent carriers for immutable data

## Answer
A record is a short way to write a class that only holds data and does not change. From one line, the compiler creates the constructor, the read methods, `equals`, `hashCode` and `toString`. I use records for DTOs, map keys and query results.

They do not fit everywhere. A JPA entity needs an empty constructor and fields that can change, so it cannot be a record. A record also cannot extend another class, although it can implement interfaces. Compared with Lombok, it needs no extra library and works with pattern matching in `switch`.

In practice I watch for two things. A record with a list is not fully immutable, because the list itself can still change, so I write `items = List.copyOf(items)` in the compact constructor. And `toString` prints all fields, so I do not put a password or a token into a record that might be logged.

## Simple
A record is a form that is filled in once. You can read it, compare it and print it, but you cannot change it.

## Code
```java
public record DateRange(LocalDate from, LocalDate to) {
    public DateRange {                               // compact constructor
        if (to.isBefore(from)) throw new IllegalArgumentException("'to' is before 'from'");
    }
    public long days() { return ChronoUnit.DAYS.between(from, to) + 1; }
}
```

## Internals
A record is final and extends `java.lang.Record`. It can implement interfaces and have methods and static fields, but no extra instance fields. Deserialization goes through the constructor, so your validation always runs.

## Mistakes
- Assuming that the content is deeply immutable. A list component can still be changed unless you copy it.
- Printing a record that holds a password or token. `toString` includes every component.

## Follow-ups
### How does a record differ from a Lombok @Value class?
A record is part of the language, so every tool understands it, and it works with pattern matching. `@Value` gives builders and more control, but it needs the Lombok dependency.
### Can a record be a Spring @ConfigurationProperties class?
Yes. Spring Boot binds the values through the constructor, which keeps the configuration immutable.

# How do sealed classes and pattern matching work together?
id: sealed-pattern-matching
subtopic: Pattern matching
difficulty: 3
levels: mid, senior
keywords: permits, exhaustive, switch, compiler, record pattern, deconstruct, default, algebraic
sources: [JEP 409: Sealed Classes](https://openjdk.org/jeps/409) | [JEP 441: Pattern Matching for switch](https://openjdk.org/jeps/441) | [JEP 440: Record Patterns](https://openjdk.org/jeps/440)
check: restrict which other classes or interfaces may extend or implement them | Pattern Matching for switch

## Answer
A sealed interface lists exactly which classes may implement it. Because that list is complete, a `switch` can handle every type, and the compiler checks that I did not forget one. Sealed classes are final since Java 17, and pattern matching in `switch` since Java 21.

A good example is the result of a payment, which can be `Approved`, `Declined` or `Pending`, each a record with its own data. One `switch` handles all three, so I do not need a long chain of `instanceof` checks. I leave out the `default` branch on purpose. If we add `Refunded` later, the compiler shows me every place that I must change, and we find the mistake at build time instead of in production.

I do not use this when other teams should be able to add their own types. In that case a normal interface with a method is better, because each type then brings its own behavior.

## Simple
The guest list is fixed, so the compiler can check that every guest has a seat. If a new guest is added, it tells you where a seat is missing.

## Code
```java
sealed interface PaymentResult permits Approved, Declined, Pending {}
record Approved(String reference) implements PaymentResult {}
record Declined(String reason) implements PaymentResult {}
record Pending(Duration retryAfter) implements PaymentResult {}

String message(PaymentResult result) {
    return switch (result) {
        case Approved(String ref)            -> "Paid, reference " + ref;
        case Declined(String reason)         -> "Declined: " + reason;
        case Pending(var wait) when wait.toMinutes() > 5 -> "We will email you";
        case Pending p                       -> "One moment, please";
    };
}
```

## Alternatives
- A method on the interface (classic polymorphism) is better when the behavior belongs to the type, or when others may add new types.
- The visitor pattern solves the same problem in older versions, with much more code.

## Mistakes
- Adding `default` out of habit. It removes the compiler's check.
- Putting a general case before a more specific one. The compiler rejects the unreachable branch.

## Follow-ups
### What happens with null?
A switch throws `NullPointerException`, as before, unless you write `case null`.
### What must the permitted subclasses declare?
Each one must be `final`, `sealed` or `non-sealed`. Records are final already.

# What are the most useful changes from Java 8 to Java 21 and 25?
id: java-8-to-21
subtopic: Versions
levels: mid, senior
keywords: var, records, text blocks, sealed, virtual threads, HttpClient, switch, sequenced, modules, lts
sources: [JDK 21 features](https://openjdk.org/projects/jdk/21/) | [JDK 25 features](https://openjdk.org/projects/jdk/25/) | [JEP 378: Text Blocks](https://openjdk.org/jeps/378)
check: Virtual Threads | Scoped Values | Text Blocks

## Answer
In daily code I notice records, text blocks, `switch` expressions, pattern matching and `var` the most, because they remove a lot of boilerplate. In the libraries, I like the new `HttpClient`, `List.of` and `Stream.toList`.

If I had to choose one change, it would be virtual threads in Java 21, since a service that calls many other services can then handle far more requests with simple blocking code. Garbage collection has also become much better, so going from 8 to 21 usually makes a service faster even without code changes. Java 25 is the next long-term version after 21, and it makes scoped values final.

I am careful with preview features and do not use them in production, because they can change or even be removed, as string templates were. When somebody asks why we should update at all, I mention security fixes and the fact that new library versions need a newer Java. Spring Boot 3, for example, needs Java 17.

## Simple
You write less code, the compiler catches more mistakes, and the same program usually runs faster.

## Internals
- **9**: modules, `List.of`, compact strings.
- **10 and 11**: `var`, `HttpClient`, `String.isBlank`.
- **14 to 17**: `switch` expressions, text blocks, records, sealed classes, pattern matching for `instanceof`.
- **21**: virtual threads, pattern matching for `switch`, sequenced collections, optional generational ZGC.
- **24 and 25**: `synchronized` no longer pins virtual threads, stream gatherers, scoped values, compact object headers as an option.

## Mistakes
- Naming preview features as if they were finished. Structured concurrency is still a preview in Java 25, and string templates were withdrawn.

## Follow-ups
### When do you use var?
When the type is obvious from the right-hand side or is long and adds nothing. I avoid it when the reader would have to look up a method to learn the type.
### What are sequenced collections?
Interfaces added in Java 21 that give ordered collections common methods, such as `getFirst`, `getLast` and `reversed`.

# How would you move a large service from Java 8 or 11 to Java 21?
id: java-migration
subtopic: Migration
difficulty: 3
levels: senior
type: scenario
keywords: dependencies, jakarta, jdeps, encapsulation, add-opens, canary, test, spring boot 3, step
sources: [JDK 21 Migration Guide: Preparing](https://docs.oracle.com/en/java/javase/21/migrate/preparing-migration.html) | [Spring Boot 3.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.0-Migration-Guide)
check: Run the jdeps tool on your application | Java 17

## Answer
I keep two things apart: the new Java version and new code. First I update the build plugins and libraries such as Lombok and Mockito, because they break first. Then I run the old code on Java 21 and fix what fails. Typical problems are removed modules such as JAXB, and code that uses JDK internals, which `jdeps --jdk-internals` finds.

If the service uses Spring Boot 2, I plan a separate step. Boot 3 renames `javax.*` to `jakarta.*`, which touches many files, so I go to the last Boot 2.7 on the new Java first. The tool OpenRewrite can make many of these changes, but I still review them.

When the tests pass, I send a small share of the traffic to the new version and compare speed, memory and errors, while the old version stays ready in case we must go back. I also remove old GC flags, because the JVM does not start with flags that no longer exist. New language features come last.

## Simple
First make the old code run on the new Java. Change the code itself later. Then, if something breaks, you know why.

## Internals
Spring Boot 3 needs at least Java 17 and moves from `javax.*` to `jakarta.*`. That affects servlets, JPA and validation, and every library that uses them. I treat it as a separate step: first the latest Boot 2.7 on the new JDK, then Boot 3.

## Example
A typical surprise is `InaccessibleObjectException` from an old serialization library. `--add-opens` gets the service running again, but I record it as debt and upgrade the library.

## Alternatives
OpenRewrite can automate many of the changes, including the `jakarta` rename. The result still needs a review.

## Mistakes
- Changing the JDK, the framework and the code style in one release. If something fails, you cannot tell why.
- Copying old GC flags. Several were removed, and the JVM then refuses to start.

## Follow-ups
### How do you convince the business to pay for this?
With security support that ends, lower hosting costs from better throughput, and libraries that no longer support old versions. I show numbers from one service first.
### What is your rollback plan?
The old image stays deployable. I avoid changes to stored or cached data formats in the same release, so both versions can run side by side.
