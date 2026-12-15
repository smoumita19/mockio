---
technology: Core Java
topic: Language basics and generics
checked: 2026-12-15
---

# Is Java pass by value or pass by reference?
id: pass-by-value
subtopic: Methods
difficulty: 1
levels: junior, mid
keywords: copy, value, reference, object, parameter, reassign, primitive, caller
sources: [Java Language Specification 21, chapter 8](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html)
check: values of the actual argument

## Answer
Java is always pass by value, which means that a method gets a copy of what is in the variable. For an `int`, that is a copy of the number, so the method cannot change my variable. For an object, the variable holds a reference, and the method gets a copy of that reference. Both then point to the same object.

This has two effects. If the method changes the object, for example with `order.setStatus(PAID)`, the caller sees it, because there is only one object. If the method writes `order = new Order()`, only its own copy points to the new object, and the caller still has the old one. For the same reason, a `swap(a, b)` method does not work in Java.

In real projects this means that I must be careful when I pass a list to other code, because that code can change my list. If I do not want that, I pass a copy.

## Simple
I give you a copy of my house key. You can go in and move the furniture, and I will see it. But if you change your copy of the key, my key stays the same.

## Code
```java
void change(List<String> names) {
    names.add("Anna");             // the caller sees this
    names = new ArrayList<>();     // the caller does not see this
    names.add("Ben");              // goes into the new list only
}
```

## Mistakes
- Saying "objects are passed by reference". The reference itself is copied, so assigning a new object has no effect outside.
- Changing a list that came in as a parameter without telling the caller.

## Follow-ups
### Why does changing a String parameter have no effect outside?
A `String` cannot change. `s = s + "x"` creates a new string and stores it only in the method's own copy of the variable.
### How can a method return two values?
I return a small record with both values. That is clearer than changing a parameter.

# What is serialization, and what do transient and serialVersionUID do?
id: serialization
subtopic: Serialization
difficulty: 2
levels: mid, senior
keywords: serializable, byte stream, transient, serialVersionUID, InvalidClassException, deserialization, json, security, untrusted
sources: [Serializable API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/io/Serializable.html) | [ObjectInputFilter API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/io/ObjectInputFilter.html)
check: deserialization will result in an InvalidClassException | untrusted data is inherently dangerous

## Answer
Serialization turns an object into bytes, so that I can save it or send it, and deserialization builds the object again from those bytes. In Java, the class must implement `Serializable`, which is an interface without methods. A field marked `transient` is left out and has its default value, such as null or 0, after reading. I use it for passwords or for values that can be calculated again.

`serialVersionUID` is the version number of the class. When Java reads the bytes, it compares that number with the one in my class and throws an `InvalidClassException` if they are different. If I do not write the number myself, Java calculates one from the class, and even a small change can give a new number, so I always set it.

In new projects I avoid Java's own serialization. Reading bytes from somebody I do not trust is dangerous, because an attacker can build data that runs code during reading. I send JSON or a format such as Avro or Protobuf instead, and meet Java serialization only in old systems, HTTP sessions and some caches.

## Simple
It is like taking furniture apart to move it, and building it again in the new house. `transient` means "do not pack this". `serialVersionUID` checks that you still have the right building instructions.

## Mistakes
- Forgetting that a field inside the object must be serializable too. Otherwise you get `NotSerializableException`.
- Reading serialized Java objects from users or from the network without a filter.

## Follow-ups
### Are static fields saved?
No. They belong to the class and not to the object.
### What happens to a final transient field?
It stays at its default value after reading, unless it is a constant. Such a field needs extra code, for example `readResolve`.

# What are generics, and what is type erasure?
id: generics-erasure
subtopic: Generics
difficulty: 2
levels: mid, senior
keywords: type parameter, compile time, erasure, object, cast, bridge, runtime, ClassCastException, raw type
sources: [Java Tutorials: Type erasure](https://docs.oracle.com/javase/tutorial/java/generics/erasure.html)
check: ensures that no new classes are created for parameterized types | Replace all type parameters in generic types with their bounds or Object

## Answer
With generics I tell the compiler which type a class or method works with, such as `List<String>`. If I then try to add a number, the code does not compile. Without generics I would need a cast everywhere, and a mistake would show up only while the program runs, as a `ClassCastException`.

Type erasure means that generics exist mostly for the compiler. After the check, it removes the type and puts in the casts for me, so `List<String>` and `List<Integer>` are the same type while the program runs. Java did this so that code from before Java 5 still works.

I notice it in several places. I cannot write `new T()` or `new T[10]`, and I cannot check `x instanceof List<String>` on an unknown object. I also cannot have two methods `print(List<String>)` and `print(List<Integer>)`, because they are the same after erasure.

When a library such as Jackson needs the full type, I pass a `TypeReference<List<Order>>`. This works because types that are written in a class declaration are kept in the class file, where Jackson can read them.

## Simple
The compiler checks the labels on the boxes. After the check, it takes the labels off. At run time, every box is just a box.

## Code
```java
static <T extends Comparable<T>> T max(List<T> items) {
    T best = items.get(0);
    for (T item : items) if (item.compareTo(best) > 0) best = item;
    return best;
}
```

## Mistakes
- Using a raw type such as `List` without `<...>`. The compiler stops checking.
- Ignoring "unchecked" warnings. The error then appears later, in a completely different place.

## Follow-ups
### How can a class know its type T at run time?
I pass it in, for example `Class<T> type`. `type.cast(x)` and `type.isInstance(x)` then work.
### What is a bounded type?
`<T extends Number>` allows only `Number` and its subclasses. Inside the method I can then call the methods of `Number`.

# When do you use ? extends and when ? super?
id: generics-wildcards
subtopic: Generics
difficulty: 3
levels: mid, senior
type: comparison
keywords: wildcard, extends, super, producer, consumer, pecs, read, write, invariant, upper bounded
sources: [Java Tutorials: Guidelines for wildcard use](https://docs.oracle.com/javase/tutorial/java/generics/wildcardGuidelines.html)
check: variable is defined with an upper bounded wildcard, using the extends keyword

## Answer
The problem behind wildcards is that a `List<Integer>` is not a `List<Number>`, although an `Integer` is a `Number`. If it were allowed, somebody could add a `Double` to my list of integers. Wildcards make methods more flexible and still keep them safe.

The rule is called PECS, which stands for "producer extends, consumer super". If I only read from the list, I use `? extends`. For example, `sum(List<? extends Number> list)` accepts a list of integers or doubles, and everything I read is a `Number`. I cannot add anything to it, because the compiler does not know the real type.

If I only write into the list, I use `? super`. `addNumbers(List<? super Integer> list)` accepts a `List<Integer>`, a `List<Number>` or a `List<Object>`, since an `Integer` fits into each of them. If I both read and write, I use the exact type.

A good example in the JDK is `Collections.copy(List<? super T> dest, List<? extends T> src)`, which reads from the source and writes to the target. I use wildcards for method parameters, mainly in shared code, but not in return types, because then every caller has to deal with them.

## Simple
`extends`: you may take things out, but not put things in. `super`: you may put things in, but you do not know exactly what you take out.

## Code
```java
static double sum(List<? extends Number> source) {   // we read
    double total = 0;
    for (Number n : source) total += n.doubleValue();
    return total;
}
static void fill(List<? super Integer> target) {     // we write
    for (int i = 0; i < 10; i++) target.add(i);
}
```

## Mistakes
- Trying to add to a `List<? extends Number>`. It does not compile, except for null.
- Thinking that `List<Object>` accepts every list. `List<?>` does.

## Follow-ups
### Why are arrays different?
`Integer[]` is accepted as `Number[]`. If I then store a `Double`, I get an `ArrayStoreException` while the program runs. Generics find the mistake when compiling.
### What is the difference between T and a wildcard?
I use `T` when the same type appears more than once, for example as a parameter and as the return type. If the type appears only once, `?` is enough.
