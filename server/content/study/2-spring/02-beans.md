---
technology: Spring and Spring Boot
topic: Beans, scopes and lifecycle
checked: 2026-12-15
---
# Which bean scopes does Spring have, and is a singleton bean thread-safe?
id: bean-scopes
subtopic: Scopes
difficulty: 1
levels: junior, mid
keywords: singleton, prototype, request, session, stateless, container, thread-safe, shared
sources: [Spring Framework: Bean scopes](https://docs.spring.io/spring-framework/reference/core/beans/factory-scopes.html)
check: Scopes a single bean definition to a single object instance for each Spring IoC container

## Answer
The default scope is singleton, which means one object for the whole application context. Prototype gives a new object each time somebody asks for the bean. Web applications also have request, session, application and websocket scopes.

A singleton is not thread-safe by itself, because all requests use the same object at the same time. I therefore keep no request data in its fields and pass that data through method parameters or store it in the database. A typical bug is a service that saves the current user in a field in one method and reads it in another. It works in every test, but in production two requests come at the same moment, and one user sees the data of the other.

Changing the bean to prototype does not fix this if it is injected into a singleton, because the same object is still shared. It is also worth saying that Spring's singleton means one object per container, not one per JVM as in the design pattern.

## Simple
A singleton is one coffee machine for the whole office. That works well, as long as nobody leaves a personal cup inside it.

## Example
A service stores the current user in a field in one method and reads it in another. In a test it works. In production, two requests at the same moment mix up their users.

## Mistakes
- Confusing it with the singleton pattern. Spring's singleton is one per container, not one per JVM.
- Using prototype scope to fix a thread-safety problem. The injected instance is still shared.

## Follow-ups
### Does Spring destroy prototype beans?
No. It creates and configures them and then forgets them, so their destroy callbacks do not run.
### How do you inject a request-scoped bean into a singleton?
Through a scoped proxy, which `@RequestScope` sets up for you. The proxy finds the right object for the current request on every call.

# Describe the lifecycle of a Spring bean.
id: bean-lifecycle
subtopic: Lifecycle
levels: mid, senior
keywords: PostConstruct, BeanPostProcessor, initialization, proxy, PreDestroy, instantiate, aware, destroy
sources: [Spring Framework: Customizing the nature of a bean](https://docs.spring.io/spring-framework/reference/core/beans/factory-nature.html) | [Spring Framework: Container extension points](https://docs.spring.io/spring-framework/reference/core/beans/factory-extension.html)
check: Methods annotated with @PostConstruct | AOP auto-proxying is implemented as a BeanPostProcessor

## Answer
Spring creates the object, injects what it needs, and then runs the init methods, such as `@PostConstruct`. Bean post-processors work before and after this init step. In the second round they can wrap the bean in a proxy, which is how `@Transactional` works. At shutdown Spring calls `@PreDestroy`, where I close connections or thread pools.

This order explains a well-known problem. If I call a `@Transactional` method from `@PostConstruct`, there is no transaction, because the proxy does not exist yet. For work at startup that needs the database, I listen for `ApplicationReadyEvent` instead, since everything is ready by then.

I also avoid slow network calls in `@PostConstruct`, because they delay the start, and one error stops the whole application. `@PreDestroy` does not run if the process is killed hard, so I never rely on it for important data.

## Simple
Create, fill, prepare, use, clean up. `@PostConstruct` is the "prepare" step, and `@PreDestroy` is the "clean up" step.

## Internals
Because the proxy is added after initialization, a `@Transactional` method called from `@PostConstruct` runs without a transaction: the call goes to the plain object, and the proxy does not exist yet.

## Example
To load a cache at startup inside a transaction, I use `@EventListener(ApplicationReadyEvent.class)`. By then all beans and their proxies are ready.

## Mistakes
- Doing slow network calls in `@PostConstruct`. They delay startup, and one failure stops the whole application.
- Forgetting that `@PreDestroy` does not run after `kill -9` or a crash.

## Follow-ups
### What is the difference between BeanPostProcessor and BeanFactoryPostProcessor?
`BeanFactoryPostProcessor` changes bean definitions before any bean exists, for example to fill in property placeholders. `BeanPostProcessor` works on each bean instance after it has been created.
### How do you run code once after startup?
With an `ApplicationRunner` or `CommandLineRunner` bean, or a listener for `ApplicationReadyEvent`.

# What happens when you inject a prototype bean into a singleton?
id: prototype-in-singleton
subtopic: Scopes
levels: mid, senior
type: scenario
keywords: once, same instance, ObjectProvider, lookup, scoped proxy, getObject, created
sources: [Spring Framework: Bean scopes](https://docs.spring.io/spring-framework/reference/core/beans/factory-scopes.html) | [Spring Framework: Method injection](https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-method-injection.html)
check: dependencies are resolved at instantiation time | Lookup method injection

## Answer
The singleton is created once, so Spring injects its parts only once. It therefore keeps the same prototype object forever, which is not what most people expect. The reason is that Spring injects when it creates the outer bean, and not on every call.

To get a new object each time, I inject an `ObjectProvider<T>` and call `getObject()` when I need one. `@Lookup` methods and scoped proxies also work. Request-scoped beans have the same problem, but there `@RequestScope` solves it with a proxy that finds the right object for each request.

Often the best answer is simpler: the object does not have to be a bean, and I create it with `new`. A prototype bean makes sense only if the object has its own state and also needs other beans, which is rare. Spring does not destroy prototype beans either, so their `@PreDestroy` method never runs and I must close resources myself.

## Simple
You asked for a new cup only once, in the morning, so you use the same cup all day. Ask the provider each time you want a fresh one.

## Code
```java
@Service
class ReportService {
    private final ObjectProvider<ReportBuilder> builders;   // ReportBuilder is a prototype
    ReportService(ObjectProvider<ReportBuilder> builders) { this.builders = builders; }

    Report create(Data data) {
        return builders.getObject().with(data).build();     // a new builder for each report
    }
}
```

## Mistakes
- Injecting the `ApplicationContext` to call `getBean`. It works, but it ties the class to the whole container.

## Follow-ups
### How does @Lookup work?
Spring creates a subclass at run time and overrides the method, so that each call returns a bean from the container. The class and the method therefore cannot be final.
### When is a prototype bean really useful?
When the object has state, is short-lived, and still needs other beans injected. That combination is rare.

# What is the difference between @Component and @Bean?
id: component-vs-bean
subtopic: Definition
difficulty: 1
levels: junior, mid
type: comparison
keywords: class, method, configuration, third-party, scanning, factory, control, library
sources: [Spring Framework: Basic concepts of @Bean and @Configuration](https://docs.spring.io/spring-framework/reference/core/beans/java/basic-concepts.html) | [Spring Framework: Classpath scanning](https://docs.spring.io/spring-framework/reference/core/beans/classpath-scanning.html)
check: The @Bean annotation is used to indicate that a method instantiates, configures, and initializes a new object to be managed by the Spring IoC container

## Answer
`@Component` goes on my own class, and Spring finds the class by scanning and creates the object. `@Bean` goes on a method, and I write the code that creates the object. For my normal services, `@Component` or `@Service` is shorter.

I use `@Bean` for classes that I cannot change, or when creating the object needs extra steps. I cannot write `@Component` on the client of a payment provider, for example, because it comes from a library. Instead I write a `@Bean` method that creates it, sets the address and the timeout, and returns it. At shutdown Spring also calls `close()` on such objects.

Two mistakes are common. If I use both for the same class, I get two beans or a name conflict. And if a component is in a package outside the main class's package, Spring does not scan it and the bean is missing.

## Simple
`@Component`: "Spring, please create this class." `@Bean`: "Spring, I create it myself, and you look after it."

## Code
```java
@Configuration
class ClientConfig {
    @Bean
    RestClient paymentClient(RestClient.Builder builder, PaymentProperties props) {
        return builder.baseUrl(props.url()).build();
    }
}
```

## Mistakes
- Defining the same class both ways. You get two beans, or a name conflict that stops Spring Boot from starting.
- Putting a component outside the package of the main class. Scanning does not find it.

## Follow-ups
### What is the default name of a bean?
For `@Component`, the class name with a lower-case first letter. For `@Bean`, the method name.
### Which method is called at shutdown for a @Bean object?
Spring looks for a public `close()` or `shutdown()` method and calls it. `@Bean(destroyMethod = "")` switches that off.
