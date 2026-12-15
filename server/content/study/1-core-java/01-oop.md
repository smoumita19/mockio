---
technology: Core Java
topic: OOP
checked: 2026-12-15
---
# What are the four principles of OOP, and how do you use them in real code?
id: oop-principles
subtopic: Principles
difficulty: 1
levels: junior, mid
keywords: encapsulation, abstraction, inheritance, polymorphism, interface, invariant, hide
sources: [Java Tutorials: OOP concepts](https://docs.oracle.com/javase/tutorial/java/concepts/index.html) | [Java Tutorials: What is an object?](https://docs.oracle.com/javase/tutorial/java/concepts/object.html)
check: known as data encapsulation

## Answer
The four principles are encapsulation, abstraction, inheritance and polymorphism. Encapsulation keeps data private, so that it changes only through methods that check the rules. Abstraction shows what an object can do and hides how it does it.

Inheritance lets one class build on another, and polymorphism lets the same call behave differently depending on the actual object. In my services I rely mostly on encapsulation and polymorphism. For example, a `PaymentProvider` interface has one class per provider, so adding a provider does not change the code that calls it.

A common mistake is to think that private fields with getters and setters are already encapsulation. If anybody can call `setBalance`, the rule is not protected. A method such as `withdraw(amount)` is better, because it checks the balance in one place and no caller can skip that check. I use inheritance the least, since deep class trees are hard to change later.

## Simple
A car shows you a steering wheel and pedals (abstraction) and keeps the engine under the hood (encapsulation). An electric car is still a car (inheritance), and pressing the pedal works in both, in different ways (polymorphism).

## Example
An `Account` class with a public `setBalance` is not encapsulated, because any caller can make the balance negative. Methods such as `withdraw(amount)` can check the rule in one place.

## Code
```java
interface PaymentProvider { Receipt charge(Money amount); }

class CheckoutService {
    private final PaymentProvider provider;      // the abstraction, not a concrete class
    CheckoutService(PaymentProvider provider) { this.provider = provider; }

    Receipt pay(Order order) { return provider.charge(order.total()); }
}
```

## Mistakes
- Reciting four definitions with no example from your own work.
- Calling a class encapsulated because it has private fields with a getter and setter for each one.

## Follow-ups
### What is the difference between abstraction and encapsulation?
Abstraction is about design: which operations the caller sees. Encapsulation is about protection: keeping the state behind those operations so that it stays valid.
### Where have you seen inheritance cause problems?
A typical case is a deep `BaseService` hierarchy. A change in the base class affects every subclass, and nobody can tell which ones depend on the old behavior. Moving the shared part into a collaborator fixes it.

# When do you use an abstract class and when an interface?
id: abstract-class-vs-interface
subtopic: Abstraction
difficulty: 1
levels: junior, mid
type: comparison
keywords: default method, state, constructor, multiple, contract, fields, sealed
sources: [Java Tutorials: Abstract methods and classes](https://docs.oracle.com/javase/tutorial/java/IandI/abstract.html) | [Java Tutorials: Default methods](https://docs.oracle.com/javase/tutorial/java/IandI/defaultmethods.html)
check: You want to share code among several closely related classes | Default methods enable you to add new functionality to the interfaces of your libraries

## Answer
I use an interface to describe what something can do, and an abstract class when closely related classes share fields or part of the work. Because a class can implement many interfaces but extend only one class, I normally start with an interface.

The two have moved closer together since Java 8, when interfaces gained default methods with code. The main difference that remains is state: an interface still cannot have instance fields or constructors.

For example, `NotificationSender` is an interface, because email and SMS share nothing except the `send` method. An `AbstractFileImporter` can be an abstract class if every importer opens the file, reads the rows and reports errors in the same order, and only the parsing differs. Even then, I often move the shared steps into a helper class and inject it, which keeps my class free to extend something else and makes it easier to test.

## Simple
An interface is a job description: it lists what you must be able to do. An abstract class is a half-finished worker: some of the work is already done, and you complete the rest.

## Example
`NotificationSender` is an interface, because email and SMS senders have nothing in common but the contract. `AbstractFileImporter` can be an abstract class if every importer opens the file, parses rows and reports errors in the same order, and only the parsing differs.

## Alternatives
- Composition: put the shared steps in a helper class and inject it. This avoids using up the single superclass.
- A sealed interface, when you want to name every allowed implementation.

## Mistakes
- Saying that interfaces cannot contain code. They can have default, static and, since Java 9, private methods.
- Using an abstract class only to share constants or utility methods.

## Follow-ups
### What happens if two interfaces provide the same default method?
The class does not compile until it overrides the method. Inside the override it can choose one with `First.super.method()`.
### Why were default methods added?
So that existing interfaces could grow without breaking every implementation. `List.sort` and `Iterable.forEach` were added this way in Java 8.

# Why do people say "prefer composition over inheritance"?
id: composition-over-inheritance
subtopic: Design
levels: mid, senior
type: comparison
keywords: coupling, delegate, is-a, has-a, fragile, override, decorator, test
sources: [Java Tutorials: Inheritance](https://docs.oracle.com/javase/tutorial/java/IandI/subclasses.html) | [Java Language Updates: Sealed classes](https://docs.oracle.com/en/java/javase/21/language/sealed-classes-and-interfaces.html)
check: A subclass inherits all the members

## Answer
With inheritance, a child class depends on how its parent works inside, so a small change in the parent can break the child. With composition, my class holds another object and uses only its public methods, which keeps the two classes more independent.

A well-known example is a class that extends `HashSet` to count added elements by overriding `add` and `addAll`. The count comes out doubled, because `addAll` calls `add` internally, and you cannot see that from outside. If the class holds a `Set` in a field instead, the problem disappears.

Composition also lets me swap the inner object, for example for a fake one in a test. The price is a few extra methods that only pass the call on. I still use inheritance when there is a true "is-a" relationship and the parent was designed to be extended.

## Simple
Inheritance means "I am a kind of that". Composition means "I have one of those and I use it". It is easier to replace a tool you hold than to replace your parent.

## Example
Suppose a class extends `HashSet` to count added elements and overrides both `add` and `addAll`. The count is doubled, because `HashSet.addAll` calls `add` internally. A class that holds a `Set` and delegates to it does not depend on that detail.

## Code
```java
class CountingSet<E> {
    private final Set<E> items = new HashSet<>();
    private int added;

    boolean add(E item) { added++; return items.add(item); }
    boolean addAll(Collection<? extends E> c) { added += c.size(); return items.addAll(c); }
}
```

## Cons
- Composition needs more small forwarding methods.
- With many small objects, the flow can be harder to follow.

## Mistakes
- Treating it as "never use inheritance". Framework base classes and sealed hierarchies are reasonable uses.

## Follow-ups
### How can you stop a class from being extended?
Mark it `final`, or make it `sealed` and list the allowed subclasses. Both state clearly that extension was not planned for.
### Which design patterns use composition?
Strategy, Decorator and Adapter all hold another object behind an interface. Decorator is a good example: it adds behavior without a new subclass for every combination.

# How does Java decide which method to call with overloading and overriding?
id: overloading-vs-overriding
subtopic: Polymorphism
levels: junior, mid
type: comparison
keywords: compile time, run time, runtime, dynamic, static type, signature, private, static
sources: [Java Tutorials: Overriding and hiding methods](https://docs.oracle.com/javase/tutorial/java/IandI/override.html) | [JLS 21, 15.12: Method invocation](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.12)
check: The version of the overridden instance method that gets invoked is the one in the subclass

## Answer
Overloading means that several methods share a name but have different parameters, and the compiler chooses between them. Overriding means that a child class replaces a method of its parent, and the JVM chooses the version while the program runs.

The important part is what each choice is based on. For overloading, only the declared type of the argument counts. If I have `print(Object o)` and `print(String s)`, and my variable is declared as `Object` but holds a string, Java calls `print(Object)`. For overriding, the real object decides, whatever the variable is declared as.

In practice I always write `@Override`, because without it a small typing mistake creates a new method and nobody warns me. Static methods cannot be overridden. They are only hidden, so there the declared type decides as well.

## Simple
Overloading: one name, several methods, and the compiler picks. Overriding: the child has its own version of the parent's method, and the real object decides.

## Code
```java
class Printer {
    void print(Object o) { System.out.println("object"); }
    void print(String s) { System.out.println("string"); }
}
Object value = "hello";
new Printer().print(value);   // "object": the declared type decides
```

## Internals
For a normal instance method, the JVM looks the method up through the object's class, usually with a method table. Static, private and `final` methods cannot be overridden, so no such choice is needed. The JIT compiler often removes the lookup by inlining when it sees only one or two real types.

## Mistakes
- Saying that static methods can be overridden. They are hidden, and the declared type decides.
- Leaving out `@Override`. With a small typing error you create an overload and nothing warns you.

## Follow-ups
### What may change when you override a method?
The return type may be a subtype, and the access may be wider. The method must not throw new or broader checked exceptions.
### Why is calling an overridable method from a constructor risky?
The subclass version runs before the subclass fields are initialized, so it can see nulls and zeros.

# Which SOLID principle has helped you most, and how would you apply it to a class that does too much?
id: solid-in-practice
subtopic: Design
difficulty: 3
levels: mid, senior
type: scenario
keywords: single responsibility, dependency inversion, open closed, interface, change, test, extract, liskov
sources: [Java Tutorials: What is an interface?](https://docs.oracle.com/javase/tutorial/java/concepts/interface.html) | [Spring: Dependency injection](https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-collaborators.html)
check: form a contract between the class and the outside world | Code is cleaner with the DI principle

## Answer
Single responsibility helps me most, because a class with one job is easy to test and safe to change. The other principles are also useful: add behavior with new classes, let a child class work wherever its parent works, keep interfaces small, and depend on interfaces instead of concrete classes.

Take an `OrderService` that validates, calculates prices, saves, sends email and creates a PDF. First I write tests for what it does today, so that I notice if I break something. Then I move out one job at a time, starting with the one that changes most often, such as pricing. In the end the service only runs the steps in order.

I do not follow the rules blindly. An interface for every class, when there will only ever be one implementation, just adds files. I stop splitting when the next step would not make any change easier.

## Simple
- **S**ingle responsibility: one reason to change.
- **O**pen/closed: add behavior without editing working code.
- **L**iskov substitution: a subtype must work wherever its parent does.
- **I**nterface segregation: small interfaces for each client.
- **D**ependency inversion: depend on abstractions, not details.

## Example
Email sending fails at times and rolls back the whole order. Once sending sits behind an interface, it can move to an event that is handled after the commit, and the order logic does not change.

## Alternatives
Leaving the class alone is a valid choice if it is stable and rarely touched. Refactoring pays off where changes are frequent.

## Mistakes
- Creating an interface for every class even though only one implementation will ever exist.
- Refactoring without tests, in the same change as a new feature.

## Follow-ups
### Give an example that breaks the Liskov substitution principle.
A `ReadOnlyList` that extends a mutable list and throws from `add`. Code that works with the parent type now fails, so the subtype is not a real substitute.
### How do you know that a class has too many responsibilities?
Unrelated tickets keep changing it, its tests need many mocks, and it is hard to name without using "and" or "Manager".
