---
technology: Spring and Spring Boot
topic: Exception handling
checked: 2026-12-15
---
# How do you handle exceptions centrally in a Spring REST API?
id: controller-advice
subtopic: Central handling
difficulty: 1
levels: junior, mid
keywords: ControllerAdvice, RestControllerAdvice, ExceptionHandler, status, ProblemDetail, log, specific, fallback
sources: [Spring MVC: Exceptions](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-exceptionhandler.html) | [Spring MVC: Controller advice](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-advice.html)
check: @ExceptionHandler | @RestControllerAdvice

## Answer
I write one class with `@RestControllerAdvice` that has an `@ExceptionHandler` method for each kind of error. Each method returns a status and a body in the same format. The controllers then need no try-catch, and clients always see the same kind of error.

Known business errors give a 4xx with a clear message. One last method handles every other `Exception`, logs the full error and returns a 500 with a neutral text. There is one detail to watch here. If I only write that last handler, Spring's own errors, such as a wrong HTTP method, become a 500 as well. I therefore extend `ResponseEntityExceptionHandler`, which already knows the right status for them.

I never return 200 with an error inside the body, because clients and monitoring would count it as a success. To test the advice, I use `@WebMvcTest` with a fake service that throws the exception, and check the status and the JSON.

## Simple
One help desk for all errors. The controllers just send problems there, and every customer gets the same kind of answer.

## Code
```java
@RestControllerAdvice
class ApiErrors extends ResponseEntityExceptionHandler {

    @ExceptionHandler(OrderNotFoundException.class)
    ProblemDetail notFound(OrderNotFoundException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, e.getMessage());
    }

    @ExceptionHandler(Exception.class)
    ProblemDetail unexpected(Exception e) {
        log.error("Unexpected error", e);
        return ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR, "Something went wrong");
    }
}
```

## Mistakes
- Returning 200 with an error inside the body. Clients, caches and monitoring then treat it as a success.
- Writing a handler for `Exception` without extending `ResponseEntityExceptionHandler`. Spring's own errors, such as an unsupported method, then also become 500.

## Follow-ups
### Which handler wins if several match?
A handler in the controller itself comes before any advice. Within one class, the closest match to the exception type wins. Between several advice classes, `@Order` decides.
### How do you test it?
With `@WebMvcTest`: the mocked service throws the exception, and the test checks the status and the JSON.

# What is ProblemDetail?
id: problem-detail
subtopic: Error format
levels: mid
keywords: rfc 9457, rfc 7807, type, title, status, detail, instance, application/problem+json
sources: [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html) | [Spring MVC: Error responses](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-rest-exceptions.html)
check: application/problem+json | ProblemDetail

## Answer
`ProblemDetail` is Spring's class for a standard error format that is defined in RFC 9457. It has been there since Spring 6 and Boot 3. The benefit is that I do not invent my own format, and clients can handle errors from all services in the same way.

It has the fields `type`, `title`, `status`, `detail` and `instance`. `type` is a web address that names the kind of error, `title` is a short text, and `detail` explains this one case. I can add my own fields, such as an error code or a list of wrong inputs. Programs should react to `type` or to my code, because the text in `detail` is meant for people.

I never put SQL or a stack trace into it. To get this format for Spring's own errors as well, I set `spring.mvc.problemdetails.enabled=true`. If clients already depend on an older format of ours, I do not change it suddenly, but treat it like any other breaking change.

## Simple
It is a standard form for errors. Every service fills in the same boxes: what happened, the status, and the details.

## Code
```java
var problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Only 2 items are left");
problem.setType(URI.create("https://api.example.com/problems/out-of-stock"));
problem.setProperty("sku", sku);
problem.setProperty("available", 2);
```

## Mistakes
- Putting stack traces, SQL or class names in `detail`.
- Asking clients to parse `detail`. It is meant for people. Programs should use `type` or an error code.

## Follow-ups
### How do you get this format for Spring's built-in errors?
Set `spring.mvc.problemdetails.enabled=true`, or extend `ResponseEntityExceptionHandler`.
### What is the type field for?
It is a URI that identifies the kind of problem, and ideally it leads to a page that explains it. The default is `about:blank`.

# Why does @ControllerAdvice not handle an exception thrown in a filter or by Spring Security?
id: filter-exceptions
subtopic: Limits
difficulty: 3
levels: mid, senior
type: scenario
keywords: DispatcherServlet, filter, AuthenticationEntryPoint, AccessDeniedHandler, HandlerExceptionResolver, before, 401, 403
sources: [Spring Security: Servlet architecture](https://docs.spring.io/spring-security/reference/servlet/architecture.html) | [Spring MVC: Exceptions](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet/exceptionhandlers.html)
check: ExceptionTranslationFilter allows translation of AccessDeniedException and AuthenticationException into HTTP responses

## Answer
`@ControllerAdvice` works inside the `DispatcherServlet`, but filters run before it, so an exception in a filter never gets there. Spring Security works in filters too and has two handlers of its own: the `AuthenticationEntryPoint` writes the 401, and the `AccessDeniedHandler` writes the 403.

People often notice this when they write their own JWT filter and throw an exception in it. They expect their usual JSON error, but the client gets an empty 401 or a 500. To keep one error format, I make both security handlers write a `ProblemDetail`, or pass the exception to my advice class through the `HandlerExceptionResolver`.

An exception from `@PreAuthorize` is a different case, because it is thrown during the controller call, where the advice can see it. If my handler for `Exception` catches everything, a 403 turns into a 500 by mistake, so I handle `AccessDeniedException` separately. I test both cases, 401 and 403, because nobody notices them in normal use.

## Simple
The help desk is inside the building. If the guard at the gate stops you, you never reach the help desk.

## Code
```java
@Bean
SecurityFilterChain api(HttpSecurity http,
        @Qualifier("handlerExceptionResolver") HandlerExceptionResolver resolver) throws Exception {
    return http
        .authorizeHttpRequests(a -> a.anyRequest().authenticated())
        .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults())
            .authenticationEntryPoint((req, res, e) -> resolver.resolveException(req, res, null, e)))
        .build();
}
```

## Mistakes
- Throwing a custom exception from a JWT filter and wondering why the client gets a 500 or an empty 401.

## Follow-ups
### What about an exception from @PreAuthorize?
It is thrown inside the controller call, so advice can catch it. A general handler for `Exception` then turns a 403 into a 500 by mistake. I rethrow `AccessDeniedException` or handle it explicitly.
### What handles errors that nothing else catches?
The servlet container forwards to `/error`, where Spring Boot's `BasicErrorController` creates the response.

# How do you handle exceptions in @Async methods and scheduled jobs?
id: async-exceptions
subtopic: Background work
levels: mid, senior
type: scenario
keywords: AsyncUncaughtExceptionHandler, void, CompletableFuture, scheduled, lost, alert, retry, executor
sources: [Spring Framework: Task execution and scheduling](https://docs.spring.io/spring-framework/reference/integration/scheduling.html)
check: AsyncUncaughtExceptionHandler

## Answer
Nobody waits for the result of such a method, so an error is easy to miss. If an `@Async` method returns a `CompletableFuture`, the exception is inside it and the caller must check it. If the method returns void, Spring only logs the error by default. A `@Scheduled` method logs the error and runs again at the next time, so I add a metric and an alert.

The bigger risk is losing the work itself. Suppose a user registers, we send the welcome email with `@Async`, and at that moment the pod restarts. The email is lost and nobody knows. For important work I therefore save "email to send" in the same transaction as the user, and a job sends it later and can retry.

Two settings are also worth checking. With three instances, a scheduled job runs three times unless I use a lock in the database, for example with ShedLock. And the queue of the `@Async` pool has no limit by default, so I set one.

## Simple
When you send somebody away to do a job, you do not see it fail. They must report back, or you need an alarm.

## Example
A registration sends the welcome email with `@Async`. If the pod restarts at that moment, the email is gone with no trace. Writing an "email to send" row in the same transaction and processing it separately solves this.

## Mistakes
- Using `@Async` for work that must not be lost.
- Running a scheduled job on three instances without a lock. It runs three times.

## Follow-ups
### How do you run a scheduled job on only one instance?
With a lock in the database, for example through ShedLock, or by using a Kubernetes CronJob.
### Which thread pool does @Async use?
Spring Boot sets up a `ThreadPoolTaskExecutor` with 8 core threads and a queue with no limit. I set a queue limit and a thread name prefix for my own pools.
