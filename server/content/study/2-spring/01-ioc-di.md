---
technology: Spring and Spring Boot
topic: IoC and dependency injection
checked: 2026-12-15
---
# What are inversion of control and dependency injection?
id: ioc-di
subtopic: Basics
difficulty: 1
levels: junior, mid
keywords: container, dependencies, constructor, coupling, test, bean, creates, interface
sources: [Spring Framework: Introduction to the IoC container](https://docs.spring.io/spring-framework/reference/core/beans/introduction.html) | [Spring Framework: Dependency injection](https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-collaborators.html)
check: is a specialized form of IoC | Code is cleaner with the DI principle

## Answer
Inversion of control means that my class does not create the objects it needs, because something outside does that. In Spring this is the container. Dependency injection is the way it is done: the container creates the objects, called beans, and passes them in, usually through the constructor.

The benefit becomes clear in an example. If `OrderService` creates `new StripeClient()` itself, every test calls Stripe, and changing the provider means changing the service. If it receives a `PaymentProvider` interface instead, a test can pass a fake and production gets the real one.

Dependency injection also works without Spring, since it is only passing objects into a constructor. Spring adds the creation, the lifecycle and the proxies. What I avoid is calling `applicationContext.getBean()` in business code, because it hides what the class really needs.

## Simple
In a restaurant you do not go to the kitchen and cook. You say what you need, and it is brought to your table. The kitchen can change its supplier without you noticing.

## Code
```java
@Service
class InvoiceService {
    private final InvoiceRepository repository;
    private final TaxCalculator taxes;

    InvoiceService(InvoiceRepository repository, TaxCalculator taxes) {  // no @Autowired needed
        this.repository = repository;
        this.taxes = taxes;
    }
}
```

## Cons
- The wiring is less visible than plain `new`, so errors can appear at startup instead of at compile time.

## Mistakes
- Treating the two terms as exact synonyms. Dependency injection is one form of inversion of control; callbacks and events are others.
- Calling `applicationContext.getBean(...)` in business code. That is a service locator, and it hides the dependencies.

## Follow-ups
### Can you use dependency injection without Spring?
Yes. Passing objects through constructors is dependency injection. Spring automates the wiring and adds lifecycle, scopes and proxies.
### What is the difference between BeanFactory and ApplicationContext?
`BeanFactory` is the basic container. `ApplicationContext` extends it with events, messages for internationalization and automatic registration of post-processors. Applications use `ApplicationContext`.

# Why is constructor injection preferred over field injection?
id: constructor-vs-field-injection
subtopic: Injection styles
difficulty: 1
levels: junior, mid
type: comparison
keywords: final, immutable, required, not null, test, circular, reflection, setter, optional
sources: [Spring Framework: Dependency injection](https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-collaborators.html)
check: The Spring team generally advocates constructor injection

## Answer
With constructor injection, the fields can be final, the object is never half ready, and I can see everything the class needs in one place. In a unit test I simply call the constructor with mocks and do not need Spring at all.

Field injection hides these dependencies and is hard to fill without Spring. It also allows a bug that constructor injection prevents: if I use an injected field inside the constructor, it is still null, because Spring fills it later. Circular dependencies show up at startup with constructors as well, instead of staying hidden.

A constructor with eight parameters looks ugly, but it is a useful warning that the class does too much. I do not need `@Autowired` when there is only one constructor, and Lombok's `@RequiredArgsConstructor` can write it for me. I use setter injection only for things that are truly optional, and field injection only in test classes.

## Simple
With a constructor, you cannot build the object without its parts. With field injection, you can, and you notice the missing part only when it fails.

## Internals
If a class has a single constructor, Spring uses it without `@Autowired`. With several constructors, you mark the one to use. Field injection happens after the constructor has finished, so the fields are still null inside it.

## Mistakes
- Using an injected field inside the constructor or a field initializer with field injection. It is null at that point.

## Follow-ups
### Where is field injection acceptable?
In test classes, where Spring or Mockito creates the object and nobody else constructs it.
### Does Lombok's @RequiredArgsConstructor change anything?
No. It generates the constructor for the final fields, so it is still constructor injection.

# The application fails to start because of a circular dependency. What do you do?
id: circular-dependency
subtopic: Wiring
levels: mid, senior
type: scenario
keywords: cycle, refactor, extract, event, lazy, constructor, allow-circular-references, third
sources: [Spring Framework: Circular dependencies](https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-collaborators.html) | [Spring Boot 2.6 Release Notes](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-2.6-Release-Notes)
check: BeanCurrentlyInCreationException | Circular References Prohibited by Default

## Answer
A circular dependency means that bean A needs B and B needs A, so Spring cannot create either one first. I treat it as a design problem, because usually both classes share some logic that belongs in a third class.

For example, `OrderService` needs `CustomerService` to load the customer, while `CustomerService` needs `OrderService` to count the orders. When I move the counting into an `OrderStatistics` class, both can use it and the circle is gone. If one side only wants to tell the other that something happened, I publish an event instead of calling it.

`@Lazy` on one parameter works as a quick fix, because Spring passes a stand-in and finds the real bean at first use. The price is that a mistake shows up only at that first call. Since Spring Boot 2.6, circles are forbidden by default, and I do not use the setting that allows them again just to hide the problem.

## Simple
To open box A you need the key in box B, and to open box B you need the key in box A. Put the shared key in a third place.

## Internals
With setter or field injection, Spring can give B an early reference to the unfinished A. That makes the cycle work by luck, and it can go wrong when A needs a proxy. Since version 2.6, Spring Boot forbids cycles by default. `spring.main.allow-circular-references=true` brings the old behavior back.

## Example
`OrderService` calls `CustomerService` to load the customer, and `CustomerService` calls `OrderService` to count the orders. Moving the count into an `OrderStatistics` class removes the cycle.

## Mistakes
- Turning the property on and forgetting it.
- Changing constructor injection to field injection only to hide the cycle.

## Follow-ups
### How do you find the cycle?
The startup error draws it as a diagram of the beans involved. In a large system, ArchUnit tests can also forbid cycles between packages.
### What are the limits of @Lazy?
A wiring mistake shows up at the first call instead of at startup, and the design problem is still there.

# There are two beans of the same type. How does Spring decide which one to inject?
id: multiple-beans
subtopic: Wiring
levels: mid
type: scenario
keywords: primary, qualifier, name, NoUniqueBeanDefinitionException, list, map, parameter name, strategy
sources: [Spring Framework: Fine-tuning with @Primary or @Fallback](https://docs.spring.io/spring-framework/reference/core/beans/annotation-config/autowired-primary.html) | [Spring Framework: Fine-tuning with qualifiers](https://docs.spring.io/spring-framework/reference/core/beans/annotation-config/autowired-qualifiers.html)
check: @Primary indicates that a particular bean should be given preference

## Answer
Spring looks by type first. If it finds more than one bean, it checks `@Qualifier`, then `@Primary`, and finally compares the parameter name with the bean names. If nothing helps, the application does not start and shows `NoUniqueBeanDefinitionException`.

I put `@Primary` on the normal choice and use `@Qualifier` where I need a special one. I do not like to depend on the parameter name, because somebody may rename it, and then the application suddenly does not start.

When I have to choose while the program runs, I inject all beans at once. With several payment providers, for example, I inject a `Map<String, PaymentProvider>`, where the key is the bean name, and pick the right one with `providers.get(type)`. A new provider is then just a new class, and no long `switch` has to change. If a bean may be missing, I use `ObjectProvider` or `Optional`.

## Simple
Two people are called Anna. Either one of them is the usual Anna (`@Primary`), or you say the full name (`@Qualifier`).

## Code
```java
interface ShippingCalculator { Money cost(Parcel parcel); }

@Component("express")  class ExpressShipping  implements ShippingCalculator { /* ... */ }
@Component("standard") class StandardShipping implements ShippingCalculator { /* ... */ }

@Service
class ShippingService {
    private final Map<String, ShippingCalculator> calculators;   // key = bean name
    ShippingService(Map<String, ShippingCalculator> calculators) { this.calculators = calculators; }
}
```

## Mistakes
- Relying on the parameter name by accident. Renaming the parameter then changes the wiring or breaks startup.
- Writing a long `switch` over types, when the injected map already gives you the strategy.

## Follow-ups
### How do you inject a dependency that may be missing?
Use `ObjectProvider<T>` and call `getIfAvailable()`, or an `Optional<T>` parameter.
### How do you control the order in an injected list?
With `@Order` on the beans, or by implementing `Ordered`.
