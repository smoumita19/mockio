---
technology: Core Java
topic: Exception handling
checked: 2026-12-15
---
# What is the difference between checked and unchecked exceptions, and when do you use each?
id: checked-vs-unchecked
subtopic: Exception types
difficulty: 1
levels: junior, mid
type: comparison
keywords: RuntimeException, compiler, declare, recover, throws, Error, rollback, programming error
sources: [Java Tutorials: Unchecked exceptions, the controversy](https://docs.oracle.com/javase/tutorial/essential/exceptions/runtime.html)
check: If a client can reasonably be expected to recover from an exception, make it a checked exception

## Answer
The compiler forces me to catch or declare a checked exception, such as `IOException`. It does not do that for unchecked exceptions, which extend `RuntimeException`. The usual rule is to use a checked exception when the caller can do something about the problem, and an unchecked one for mistakes in the code.

For example, too little money in an account is an expected case that the caller can react to, while a negative amount is a mistake and deserves an `IllegalArgumentException`. In Spring services I use mostly unchecked exceptions, because most callers cannot fix the problem and one central handler deals with it anyway.

There is also a trap in Spring: if a checked exception leaves a `@Transactional` method, the transaction commits by default. What I avoid most is a catch block that only writes a log line and goes on, because the program then continues with wrong data.

## Simple
Checked: the compiler says "you must deal with this". Unchecked: the compiler says nothing, and the error goes up until somebody catches it.

## Internals
`Throwable` has two subclasses. `Error` is for serious problems such as `OutOfMemoryError`, which an application normally should not catch. `Exception` is the parent of everything else, and everything under it is checked, except `RuntimeException` and its subclasses.

## Example
`InsufficientFundsException` is something a payment flow can react to, so some teams make it checked. `IllegalArgumentException` for a negative amount is a bug in the caller, so it is unchecked.

## Alternatives
For an expected outcome, such as "not found", a return type such as `Optional` or a sealed result type is often clearer than any exception.

## Mistakes
- Catching `Exception` and only logging it. The caller continues as if nothing had happened.
- Forgetting that a checked exception does not roll back a Spring transaction by default.

## Follow-ups
### Why do checked exceptions work badly with lambdas?
The standard functional interfaces do not declare any, so the lambda has to catch and wrap them. This is one reason why modern APIs prefer unchecked exceptions.
### Should you ever catch Throwable?
Only at the edge of a thread or framework, to log the failure and stop cleanly. Business code should not.

# How does try-with-resources work, and what are suppressed exceptions?
id: try-with-resources
subtopic: Resources
levels: mid
keywords: AutoCloseable, close, reverse order, suppressed, getSuppressed, finally, leak
sources: [Java Tutorials: The try-with-resources statement](https://docs.oracle.com/javase/tutorial/essential/exceptions/tryResourceClose.html)
check: the close methods of resources are called in the opposite order of their creation

## Answer
I open the resource in the brackets after `try`, and Java closes it for me at the end, whether the code succeeds or fails. The resource has to implement `AutoCloseable`, and if there are several, they are closed in reverse order.

If both my code and `close()` fail, I get the exception from my code, and the one from `close()` is attached to it as a "suppressed" exception. With a hand-written `finally` block, the second error could replace the first one, and the real cause would be lost.

This matters in production. A typical story is a service that starts to time out after some hours, because one error path did not close its database connection and the pool slowly ran empty. People also forget that `Files.lines` and Spring Data methods that return a `Stream` hold a resource. I still use `finally` for things that cannot be closed this way, such as `lock.unlock()`.

## Simple
It is a door that closes by itself after you walk through, even if you leave in a hurry.

## Code
```java
try (Connection c = dataSource.getConnection();
     PreparedStatement ps = c.prepareStatement(SQL)) {
    ps.setLong(1, id);
    try (ResultSet rs = ps.executeQuery()) {
        return rs.next() ? map(rs) : null;
    }
}   // rs, ps and c are closed, even after an exception
```

## Example
A service starts to time out after a few hours because one error path never closed its database connection, and the pool ran empty. try-with-resources removes this whole group of bugs.

## Mistakes
- Closing resources after the `try` block instead of inside it. An exception skips the close.
- Forgetting that streams from `Files.lines` and Spring Data's `Stream` results hold a resource and need closing too.

## Follow-ups
### How do you read a suppressed exception?
Call `getSuppressed()` on the main exception. A printed stack trace also shows it under "Suppressed:".
### Can you use a variable declared before the try?
Yes, since Java 9, if the variable is final or effectively final: `try (resource) { ... }`.

# What happens when try or finally contains a return statement?
id: finally-return
subtopic: Control flow
levels: junior, mid
keywords: overrides, discards, lost, swallow, evaluated, System.exit, finally
sources: [JLS 21, 14.20.2: Execution of try-finally](https://docs.oracle.com/javase/specs/jls/se21/html/jls-14.html#jls-14.20.2) | [Java Tutorials: The finally block](https://docs.oracle.com/javase/tutorial/essential/exceptions/finally.html)
check: The finally block always executes when the try block exits

## Answer
The `finally` block runs even when the `try` block returns or throws. If `try` contains a `return`, Java first works out the value, then runs `finally`, and only then returns. If `finally` has its own `return`, it replaces that value and also hides any exception, so nobody sees the error. That is why I never return or throw from `finally`.

A tricky follow-up is what happens when `finally` changes the returned object. With a number, the caller gets the old value, because it was already saved. With a list, the caller does see the change, since only the reference was saved and both point to the same list.

I would also not say that `finally` always runs. It is skipped after `System.exit()`, when the JVM crashes, and when somebody kills the process.

## Simple
`finally` always has the last word. If it also returns something, it wins over the `try` block and even hides errors.

## Code
```java
static int value() {
    int x = 1;
    try { return x; }          // the value 1 is saved here
    finally { x = 2; }         // too late to change it
}                              // returns 1

static int swallowed() {
    try { throw new IllegalStateException(); }
    finally { return 0; }      // the exception is gone
}
```

## Mistakes
- Saying that `finally` always runs. It does not after `System.exit`, when the JVM crashes, or when the process is killed.

## Follow-ups
### What if the try block returns an object, and finally changes that object?
The caller sees the change. The saved value is the reference, and both point to the same object.
### Do you still need finally?
Yes, for cleanup that is not an `AutoCloseable`, such as `lock.unlock()` or clearing a `ThreadLocal`.

# How do you design exception handling for a layered service?
id: exception-strategy
subtopic: Design
difficulty: 3
levels: mid, senior
type: scenario
keywords: cause, translate, central, handler, log once, context, retry, status code
sources: [Java Tutorials: Chained exceptions](https://docs.oracle.com/javase/tutorial/essential/exceptions/chained.html) | [Spring MVC: Error responses](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-rest-exceptions.html)
check: An application often responds to an exception by throwing another exception | RFC 9457

## Answer
I use a small set of my own exceptions, such as `OrderNotFoundException`, and translate technical errors into them where they appear, always keeping the original cause. The layers in between catch nothing. One central handler turns each type into an HTTP status with a safe message and logs it once.

Logging only once has a practical reason. If the repository, the service and the controller all log the same error, one problem looks like three when somebody is on call at night. The client never sees `e.getMessage()` of an unexpected error, because it can contain SQL or internal names. Instead it gets a neutral text and a request ID, which leads me to the full error in the logs.

I retry only errors that go away by themselves, such as a timeout, and only when it is safe to run the operation twice. For an expected result, such as an empty search, I do not use an exception at all.

## Simple
Catch an error only where you can do something useful. Let the rest go up to one place that logs it once and gives the user a clear answer.

## Code
```java
try {
    return paymentClient.charge(request);
} catch (HttpTimeoutException e) {
    throw new PaymentUnavailableException("Payment timed out for order " + orderId, e);
}
```

## Example
Without a plan, a single failed database call is logged by the repository, the service and the controller. During an incident it looks like three problems. Logging once, at the edge, gives one entry with the full context.

## Alternatives
Result types (`Success` or `Failure`) make failures visible in the method signature. They suit complex domain flows, but they add code to every call.

## Mistakes
- Logging and rethrowing at every layer.
- Wrapping without the cause, so that the original stack trace is lost.
- Sending `e.getMessage()` of an unexpected error to the client. It can reveal internal details.

## Follow-ups
### How would you decide what can be retried?
Timeouts, connection errors and responses such as 503 are candidates. Validation errors are not. A write also needs an idempotency key, because the first attempt may have succeeded.
### Are exceptions expensive?
Creating one costs time mainly because it records the stack trace. That is fine for rare events and bad for normal control flow in a hot loop.

# What makes a good custom exception?
id: custom-exception
subtopic: Design
levels: mid
keywords: cause, context, unchecked, meaningful, error code, fields, catch, constructor
sources: [Java Tutorials: Creating exception classes](https://docs.oracle.com/javase/tutorial/essential/exceptions/creating.html)
check: Do you need an exception type that isn't represented by those in the Java platform?

## Answer
I create a custom exception only if somebody will catch it separately or if it needs its own response. Otherwise a standard one, such as `IllegalArgumentException`, is enough.

A good one has a name that says what went wrong, carries useful data in fields, and keeps the original cause. For example, `InsufficientBalanceException` holds the account ID and the missing amount, so the central handler can build a clear 409 response without reading the message text. I also add a stable error code, such as `INSUFFICIENT_BALANCE`, so that clients do not depend on Java class names.

The message is written for the person who reads the log, and it never contains personal data. I also avoid creating dozens of classes that are all handled in the same way, because they add names without adding information.

## Simple
The name tells you what went wrong, the fields tell you where, and the cause tells you why.

## Code
```java
public class InsufficientStockException extends RuntimeException {
    private final String sku;
    private final int requested;
    private final int available;

    public InsufficientStockException(String sku, int requested, int available) {
        super("Not enough stock for %s: requested %d, available %d".formatted(sku, requested, available));
        this.sku = sku;
        this.requested = requested;
        this.available = available;
    }
}
```

## Mistakes
- Creating dozens of classes that all get the same treatment.
- Putting personal data or secrets in the message. It ends up in the logs.

## Follow-ups
### Why store values in fields and not only in the message?
The handler can then build a structured response or a metric without parsing text.
### Error codes or exception classes?
Both. The class drives handling inside the service. A stable code in the response lets clients react without depending on Java names or message wording.
