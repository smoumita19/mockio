---
technology: Core Java
topic: Design patterns
checked: 2026-12-15
---

# How do you write a thread-safe singleton?
id: singleton
subtopic: Creational patterns
difficulty: 2
levels: mid, senior
keywords: private constructor, enum, holder, volatile, double-checked, lazy, static, reflection, serialization, one instance
sources: [Java Language Specification 21, chapter 12: class initialization](https://docs.oracle.com/javase/specs/jls/se21/html/jls-12.html) | [Java Language Specification 21, chapter 8: enum classes](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html)
check: initialization lock | enum class has no instances other than those defined by its enum constants

## Answer
A singleton is a class with only one object. The constructor is private, and a static method returns the object. The simple version with `if (instance == null) instance = new X()` is not safe, because two threads can both see null and create two objects.

There are three good ways to write it. The shortest is an enum with one value, because Java makes sure that it exists only once, even with serialization and reflection. The second is the holder idiom, where a private static inner class holds the object. Java loads that class on first use and lets only one thread do it, so I get a lazy object without any lock in my code. The third is double-checked locking, which also works, but only if the field is `volatile`. Otherwise another thread can see an object that is not completely built yet.

In real projects I rarely write one myself. A Spring bean is already a singleton for the application, and I can replace it in a test. A classic singleton is global state: it hides what a class depends on, and it lets tests influence each other.

## Simple
There is only one key to the room, and everybody uses the same one. The hard part is to make sure that two people who arrive together do not each make a key.

## Code
```java
public enum AppClock { INSTANCE; }

public final class Registry {
    private Registry() {}
    private static class Holder { static final Registry INSTANCE = new Registry(); }
    public static Registry get() { return Holder.INSTANCE; }
}

public final class Config {
    private static volatile Config instance;
    private Config() {}
    public static Config get() {
        Config c = instance;
        if (c == null) {
            synchronized (Config.class) {
                c = instance;
                if (c == null) instance = c = new Config();
            }
        }
        return c;
    }
}
```

## Mistakes
- Forgetting `volatile` in double-checked locking.
- Keeping data that changes in a singleton without thinking about threads. One object does not mean that it is thread-safe.

## Follow-ups
### How can somebody break a singleton?
With reflection on the private constructor, by reading a serialized copy, or with two class loaders. An enum protects against the first two.
### How is a Spring singleton different?
Spring keeps one object per bean and container. The class itself does not stop anybody from calling `new`.

# How do you replace a long if-else or switch with the strategy pattern?
id: strategy-pattern
subtopic: Behavioral patterns
difficulty: 2
levels: mid, senior
type: scenario
keywords: interface, implementation, map, open closed, spring, inject, factory, if-else, new class
sources: [Spring Framework: Fine-tuning injection and collections](https://docs.spring.io/spring-framework/reference/core/beans/annotation-config/autowired.html)
check: Map instances can be autowired as long as the expected key type is String

## Answer
Say the checkout has `if (type == CARD) ... else if (type == PAYPAL) ...`, and the same check appears in five places. Each new payment type means that I change all five, and I may forget one. With the strategy pattern, I create an interface `PaymentStrategy` with a method `pay` and give each type its own class. The checkout asks for the right strategy and calls `pay` without knowing the details.

In Spring this is very short. Every strategy is a bean that says which type it supports. I inject them all as a list and build a map once in the constructor. To add a new type, I write one new class and change nothing else. This is also a good example of the open/closed principle, and each class is easy to test alone.

I do not do it for every `if`. Two cases that never change are easier to read as a simple `if`. If the cases are fixed and I want the compiler to check that none is missing, a sealed interface or an enum with a `switch` is better. Strategy is good when the number of cases grows, or when each case has its own dependencies.

## Simple
One person who knows every language is hard to find. It is easier to have a list of translators and to call the right one.

## Code
```java
interface PaymentStrategy {
    PaymentType type();
    Receipt pay(Order order);
}

@Service
class Checkout {
    private final Map<PaymentType, PaymentStrategy> byType;

    Checkout(List<PaymentStrategy> all) {
        byType = all.stream().collect(Collectors.toMap(PaymentStrategy::type, Function.identity()));
    }
    Receipt pay(PaymentType type, Order order) {
        PaymentStrategy s = byType.get(type);
        if (s == null) throw new IllegalArgumentException("Unsupported payment type: " + type);
        return s.pay(order);
    }
}
```

## Mistakes
- Forgetting the case that no strategy fits. Then there is a `NullPointerException` in production.
- Moving the long `switch` into a factory and saying that the problem is gone.

## Follow-ups
### What is the difference between strategy and factory?
A factory decides which object to create. A strategy is the object that does the work in one of several ways. They are often used together.
### What happens if two strategies have the same type?
`toMap` throws an exception for the duplicate key, so the application does not start. That is good, because I notice it at once.

# Which design patterns does Spring use, and which have you used yourself?
id: patterns-in-spring
subtopic: Patterns in practice
difficulty: 2
levels: mid, senior
keywords: proxy, singleton, factory, template method, observer, strategy, adapter, builder, decorator, chain of responsibility
sources: [Spring Framework: Bean scopes](https://docs.spring.io/spring-framework/reference/core/beans/factory-scopes.html) | [Spring Framework: Proxying mechanisms](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html)
check: one and only one instance of a particular class is created per ClassLoader | JDK dynamic proxies

## Answer
The most important pattern in Spring is the proxy. `@Transactional`, `@Cacheable` and `@Async` all work because Spring puts an object in front of my bean. The container itself is a factory that creates objects for me, and the beans are singletons by default.

Several others are easy to recognize. `JdbcTemplate` is a template, because it handles the connection and the errors while I only write the SQL. Application events follow the observer pattern, and the security filters form a chain of responsibility, in which each filter does its part and passes the request on.

In my own code I use strategy the most, when there are several ways to do the same thing. I use a builder for objects with many optional values, and an adapter around an outside API, so that its classes do not spread through my code.

I do not start with a pattern, though. I write simple code first and use a pattern when I have the problem that it solves. The name helps in a review, because one word explains the idea, but too many patterns make simple code hard to read.

## Simple
Patterns are like known recipes. The name saves a long explanation, but you do not need a recipe to make toast.

## Mistakes
- Listing ten pattern names without one real example.
- Saying that Spring's singleton is the same as the classic singleton. It is one per container, not one per class loader.

## Follow-ups
### What is the difference between proxy and decorator?
Both put an object in front of another one with the same interface. A proxy controls the access, such as starting a transaction. A decorator adds a feature, such as compression on a stream.
### When is a builder better than a constructor?
When there are many values and most are optional. The names make the call easy to read. For two or three required values, a constructor or a record is simpler.
