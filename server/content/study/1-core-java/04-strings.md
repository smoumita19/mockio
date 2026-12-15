---
technology: Core Java
topic: Strings and immutability
checked: 2026-12-15
---
# Why is String immutable in Java?
id: string-immutable
subtopic: String
difficulty: 1
levels: junior, mid
keywords: pool, share, thread-safe, security, hash, cache, class loading, safe
sources: [String API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/String.html)
check: Because String objects are immutable they can be shared

## Answer
A `String` never changes after it is created, and Java gains several things from that. Equal literals can share one object in the string pool, many threads can use a string without locks, and the hash code can be stored, which makes strings fast and safe as map keys. It also helps security, because a file path cannot change between the check and the use.

The cost is that every "change" creates a new object, so I use a `StringBuilder` when I build text in a loop. A common mistake is to call `name.trim()` and ignore the result. Since the old string stays as it was, I have to write `name = name.trim()`.

It is also important not to mix up final and immutable. `final` means that a variable cannot point to another object, while immutable means that the object itself cannot change. `String` achieves this with a final class and a private array that it never hands out.

## Simple
A string is like printed text: you cannot edit it, you can only print a new page. So everybody can share the same page without fear.

## Internals
The class is `final`, and its content sits in a private final array that is never exposed. Since Java 9 this is a `byte[]` with one byte per character for Latin-1 text and two bytes otherwise (compact strings). The hash is computed on the first call to `hashCode()` and then stored.

## Example
`name.trim()` on its own line does nothing useful, because the result is a new string. It has to be assigned: `name = name.trim()`.

## Mistakes
- Confusing a `final` variable with an immutable object. `final` stops you from assigning the variable again; it does not freeze the object.

## Follow-ups
### Can a String be changed through reflection?
In older versions it was possible. Since Java 16 the JDK's internals are strongly encapsulated by default, so the attempt fails unless the package is opened on the command line.
### Why do some guidelines ask for char[] for passwords?
An array can be overwritten after use, while a string stays in memory until it is garbage collected. It reduces the exposure but does not remove it, because frameworks often create strings anyway.

# What is the string pool, and how do literals differ from new String()?
id: string-pool
subtopic: String
difficulty: 1
levels: junior, mid
keywords: literal, intern, heap, same reference, equals, new object, pool, deduplication
sources: [String API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/String.html) | [JEP 192: String Deduplication in G1](https://openjdk.org/jeps/192)
check: All literal strings and string-valued constant expressions are interned

## Answer
The string pool holds one shared copy of each string literal. If I write `"a"` twice in my code, both refer to the same object, whereas `new String("a")` always creates a separate one. That is why `==` sometimes works for strings and sometimes does not, so I always compare them with `equals()`.

A classic follow-up asks how many objects `new String("java")` creates. The answer is one or two: the new object itself, plus the shared literal if it was not in the pool yet. I can get the shared copy of any string with `intern()`.

Since Java 7 the pool has been on the normal heap, so unused strings can be removed by the garbage collector. I almost never call `intern()` myself. If a heap dump shows many equal strings, I would rather turn on string deduplication in the garbage collector, because that needs no change in the code.

## Simple
The pool is a shared shelf. The literal `"a"` takes the copy from the shelf. `new String("a")` makes a private copy with the same text.

## Code
```java
String a = "java";
String b = "ja" + "va";             // a constant expression, joined by the compiler
String c = new String("java");
a == b;                              // true
a == c;                              // false
a == c.intern();                     // true
```

## Internals
The pool is a hash table inside the JVM. Since Java 7 its strings are on the normal heap, so unused ones can be garbage collected.

## Alternatives
If a heap dump shows many duplicate strings, G1 can share their content in the background with `-XX:+UseStringDeduplication`. This needs no code change and is safer than calling `intern()` everywhere.

## Mistakes
- Saying that the pool is in PermGen or Metaspace. That was true of PermGen up to Java 6.
- Calling `intern()` on user input. It fills the pool with values that are used once.

## Follow-ups
### How many objects does new String("java") create?
One new object on the heap for the `new`. The pooled literal is a second one if it did not exist before.
### Is a string joined at run time pooled?
No. Only literals and constant expressions are. A value that contains a non-final variable creates a new object.

# String, StringBuilder or StringBuffer: what is the difference?
id: stringbuilder-vs-stringbuffer
subtopic: Building text
difficulty: 1
levels: junior, mid
type: comparison
keywords: mutable, synchronized, loop, concatenation, invokedynamic, capacity, quadratic
sources: [StringBuilder API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/StringBuilder.html) | [JEP 280: Indify String Concatenation](https://openjdk.org/jeps/280)
check: with no guarantee of synchronization | invokedynamic

## Answer
A `String` cannot change, while a `StringBuilder` can, so I use the builder to put text together in one thread. `StringBuffer` does the same but locks every method, and new code rarely needs that.

For one simple line I just use `+`, because the compiler already makes it efficient. In a loop it is different, since each `+=` copies all the text that is already there. Twice as many strings then mean about four times the work, whereas with a single `StringBuilder` the work only doubles.

`StringBuffer` does not even help much with threads. Each `append` is safe on its own, but another thread can still write something between two of them. When I only need a separator between values, I use `String.join` or `Collectors.joining(", ")`, which is the easiest to read.

## Simple
`String` is a printed page. `StringBuilder` is a whiteboard for one person. `StringBuffer` is a whiteboard with a lock on it.

## Internals
Since Java 9, `a + b + c` compiles to an `invokedynamic` call that computes the final size and copies once. This works per expression, so it does not help with `+=` across loop iterations.

## Code
```java
StringBuilder csv = new StringBuilder(rows.size() * 64);
for (Row r : rows) csv.append(r.id()).append(',').append(r.name()).append('\n');
return csv.toString();
```

## Alternatives
`String.join` and `Collectors.joining(", ")` are clearer when you only need a separator. For large output, write to a stream or writer instead of building the whole text in memory.

## Mistakes
- Replacing every `+` with a `StringBuilder`. For one expression it only makes the code harder to read.

## Follow-ups
### Why is StringBuffer rarely useful even with several threads?
Each call is synchronized, but a sequence of appends is not, so the output can still be mixed up. You would need a lock around the whole sequence anyway.
### Why give StringBuilder an initial capacity?
It starts with room for 16 characters and copies its content each time it grows. A good estimate avoids those copies for large texts.

# How do you design an immutable class?
id: immutable-class
subtopic: Immutability
levels: mid, senior
keywords: final, private, defensive copy, no setters, record, List.copyOf, constructor, thread
sources: [Java Tutorials: A strategy for defining immutable objects](https://docs.oracle.com/javase/tutorial/essential/concurrency/imstrat.html) | [List API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/List.html)
check: Don't provide "setter" methods | Don't share references to the mutable objects

## Answer
I make the class final and all its fields private and final, set everything in the constructor, and write no setters. If the constructor receives something that can change, such as a list, I make a copy, because otherwise the caller could still change my data later. For the same reason, a getter returns a copy or a read-only view.

The benefit is that I can share the object between threads without locks, use it as a map key and cache it, and that I have to check the data only once. The cost is a new object for every change, which is rarely a problem in Java.

For plain data I use a record, although a record does not copy its lists, so I still do that in its constructor. I use `List.copyOf` for this. `Collections.unmodifiableList` is not enough, because it is only a view, and my object would change whenever the caller changes the original list.

## Simple
Set everything once in the constructor, and never let anybody outside hold an object that can change your data.

## Code
```java
public record Order(String id, List<Item> items) {
    public Order {                          // compact constructor
        Objects.requireNonNull(id);
        items = List.copyOf(items);         // a defensive copy; also rejects nulls
    }
    Order withItem(Item extra) {
        return new Order(id, Stream.concat(items.stream(), Stream.of(extra)).toList());
    }
}
```

## Internals
Final fields have a special guarantee in the Java Memory Model. Once the constructor finishes, other threads see the correct values without synchronization, as long as `this` did not escape during construction.

## Pros
- Safe to share between threads.
- Safe as a map key or a cached value.
- Easier to reason about, because the state is checked once.

## Cons
- A new object for every change.
- Updating deeply nested data takes more code.

## Mistakes
- Returning the internal `Date`, array or list directly.
- Using `Collections.unmodifiableList` in the constructor. It is a view, so the caller's later changes still show through.

## Follow-ups
### What is the difference between List.copyOf and Collections.unmodifiableList?
`List.copyOf` takes a snapshot. `unmodifiableList` wraps the original, so changes to the original are visible.
### Does immutability hurt performance?
Usually not in a noticeable way. Short-lived objects are cheap to create and collect. I would only reconsider it in a hot path after profiling.
