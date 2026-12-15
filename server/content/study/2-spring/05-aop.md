---
technology: Spring and Spring Boot
topic: AOP and proxies
checked: 2026-12-15
---
# What is AOP, and where do you use it in Spring?
id: aop-basics
subtopic: Basics
difficulty: 1
levels: junior, mid
keywords: cross-cutting, aspect, advice, pointcut, join point, transaction, logging, security, around
sources: [Spring Framework: AOP concepts](https://docs.spring.io/spring-framework/reference/core/aop/introduction-defn.html)
check: In Spring AOP, a join point always represents a method execution

## Answer
Some things are needed in many classes, such as transactions, security checks or measuring time. Aspect-oriented programming keeps that code in one place, outside the business code. An aspect has two parts: the code to run, called advice, and a rule for where to run it, called a pointcut.

In Spring this works only for method calls on beans. I use it every day through `@Transactional`, `@Cacheable` and `@PreAuthorize`, but I rarely write my own aspects. A good case for one would be an annotation that measures how long a method takes, so that the business code has only one extra line.

The danger is that the behavior is invisible where the method is called, which makes debugging harder. I therefore keep aspects small and use an annotation as the rule, not a package name. If somebody moved the class to another package, the aspect would silently stop. In `@Around` advice I must also call `proceed()` and return its result.

## Simple
A guard at the door checks everybody who comes in. The people inside do not need to write their own check.

## Code
```java
@Aspect
@Component
class TimingAspect {
    private final MeterRegistry metrics;
    TimingAspect(MeterRegistry metrics) { this.metrics = metrics; }

    @Around("@annotation(timed)")
    Object measure(ProceedingJoinPoint call, Timed timed) throws Throwable {
        var sample = Timer.start(metrics);
        try {
            return call.proceed();
        } finally {
            sample.stop(metrics.timer("method.time", "name", call.getSignature().getName()));
        }
    }
}
```

## Cons
- The behavior is not visible at the call site, so debugging is harder.
- A broad pointcut can slow down or change code that nobody thought about.

## Mistakes
- Forgetting to call `proceed()` or to return its result in `@Around` advice.
- Using string patterns on package names. A refactoring silently switches the aspect off. An annotation is safer.

## Follow-ups
### What types of advice are there?
Before, after returning, after throwing, after (finally) and around. Use the weakest one that does the job.
### How is full AspectJ different from Spring AOP?
AspectJ changes the bytecode, so it also works for private methods, constructors, field access and calls inside the same object. Spring AOP is simpler and covers most needs with proxies.

# JDK dynamic proxy or CGLIB: how does Spring create proxies?
id: jdk-vs-cglib-proxy
subtopic: Proxies
difficulty: 3
levels: mid, senior
type: comparison
keywords: interface, subclass, final, proxyTargetClass, private, class-based, override
sources: [Spring Framework: Proxying mechanisms](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html) | [Spring Framework: AOP proxies](https://docs.spring.io/spring-framework/reference/core/aop/introduction-proxies.html)
check: final classes cannot be proxied, because they cannot be extended

## Answer
Both put an object in front of my bean. A JDK proxy implements the same interfaces as the bean and passes the calls on, while CGLIB creates a subclass of my class and overrides its methods. Plain Spring uses a JDK proxy if the bean has an interface and CGLIB if it does not. Spring Boot uses CGLIB by default.

Because CGLIB needs a subclass, it cannot work with final classes, and it skips final and private methods. In Kotlin all classes are final by default, so a compiler plugin has to open them. With a JDK proxy I must inject the interface, and a cast to the class ends in a `ClassCastException`.

One more surprise is reading a field directly from a CGLIB proxy. The proxy has its own empty fields, so I get null or zero and should call a method instead. The speed is not a concern, because a proxy costs almost nothing compared with a database call.

## Simple
A JDK proxy copies the job description (the interface). CGLIB makes a child of the class. A final class cannot have children, so CGLIB cannot help there.

## Example
A Kotlin class is final by default, so `@Transactional` on it fails. The `kotlin-spring` compiler plugin opens these classes automatically.

## Mistakes
- Casting a bean to its class when it has a JDK proxy. The proxy only implements the interfaces, so you get `ClassCastException`.
- Reading a field directly on a CGLIB proxy, such as `service.counter`. The proxy has its own empty fields. Use a method.

## Follow-ups
### How can you tell whether an object is a proxy?
`AopUtils.isAopProxy(bean)`, or its class name: CGLIB proxies contain `$$SpringCGLIB$$`.
### Does a proxy slow down calls?
A little for each call, usually far less than a database query. It only matters in very hot loops.

# Why does @Transactional or @Cacheable not work when you call the method from the same class?
id: self-invocation
subtopic: Proxies
levels: mid, senior
type: scenario
keywords: proxy, this, bypass, another bean, self, TransactionTemplate, external call, inside
sources: [Spring Framework: Proxying mechanisms](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html) | [Spring Framework: Using @Transactional](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)
check: only external method calls coming in through the proxy are intercepted

## Answer
Spring puts a proxy in front of the bean, and the proxy handles the annotation. A call from another bean goes through the proxy. When a method calls another method of the same object, however, the call goes to `this`, the real object. The proxy never sees it, so the annotation does nothing, and there is no warning.

A typical example is an import in which `importAll()` loops over the rows and calls `importOne()` in the same class, marked with `@Transactional(REQUIRES_NEW)`. I expect one transaction per row, but the rows share the outer one or have none at all, so one bad row can spoil everything.

My usual fix is to move the method into another bean, and for just a few lines I use `TransactionTemplate`. The same problem exists with `@Async`, `@Cacheable`, `@Retryable` and `@PreAuthorize`. For `@PreAuthorize` it is even a security hole, because the check is simply skipped.

## Simple
The guard stands at the front door. If you walk from one room to another inside the house, you never pass the guard.

## Code
```java
@Service
class ImportService {
    public void importAll(List<Row> rows) {
        rows.forEach(this::importOne);      // bypasses the proxy: no new transaction
    }
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void importOne(Row row) { /* ... */ }
}
```

## Alternatives
- Inject the bean into itself, lazily. It works but looks odd, so it needs a comment.
- AspectJ weaving, which has no proxy. It is powerful but adds a build or startup step.

## Mistakes
- Testing it only through another bean, where it works, and assuming the internal call does the same.

## Follow-ups
### Which other annotations have this problem?
All that use proxies: `@Async`, `@Cacheable`, `@PreAuthorize`, `@Retryable` and `@Validated`.
### Why do @Bean method calls inside a @Configuration class work?
There the object itself is an instance of the CGLIB subclass, so `this` is already the enhanced object.

# If a method has several aspects, in which order do they run?
id: aspect-order
subtopic: Ordering
difficulty: 3
levels: senior
keywords: order, highest precedence, retry, transaction, outer, inner, nested, commit
sources: [Spring Framework: Declaring advice](https://docs.spring.io/spring-framework/reference/core/aop/ataspectj/advice.html)
check: The highest precedence advice runs first "on the way in"

## Answer
The aspects lie around the method like layers. The one with the lowest `@Order` number is the outer layer, so it starts first and ends last. Without a number, the order is not defined.

It matters most for retry and transactions. Retry must be outside, so that each try gets a new transaction. If it is inside, all tries share one transaction. After the first error that transaction may already be marked for rollback, and then the commit fails at the end even though the second try worked.

Optimistic locking shows this well, because the conflict is often found only at the commit, after my method has ended. A retry inside the transaction has finished by then and never sees the error. Security checks should also be outside, so that a forbidden call does not take a database connection. I do not trust an order that I happened to see once, so I write a test that forces the first try to fail.

## Simple
Think of a letter in two envelopes. You open the outer one first. Retry must be the outer envelope, so that every new try gets a fresh transaction.

## Example
A method has retry and `@Transactional` and fails on an optimistic lock. The conflict only appears at commit. An inner retry has finished by then and never sees the exception. With the retry outside, the whole transaction is repeated with fresh data.

## Internals
The transaction advice has the lowest precedence by default, so it is the innermost layer, close to your method. You can change this with `@EnableTransactionManagement(order = ...)`.

## Mistakes
- Saying that an inner retry always fails. It can work if nothing marked the transaction for rollback. With JPA errors it usually cannot, so do not rely on it.
- Relying on the order that you happened to see in one test run.

## Follow-ups
### How would you verify the order?
With an integration test that forces the failure and checks the result, for example that two transactions were started. Debug logging for `org.springframework.transaction` also shows each begin and commit.
### Where should security checks sit?
Outside, before the transaction, so that a rejected call does not use a database connection.
