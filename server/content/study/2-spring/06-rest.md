---
technology: Spring and Spring Boot
topic: REST APIs
checked: 2026-12-15
---
# What happens inside Spring MVC when a request arrives?
id: dispatcher-servlet
subtopic: Request flow
levels: mid, senior
keywords: DispatcherServlet, HandlerMapping, HandlerAdapter, filter, interceptor, HttpMessageConverter, argument, jackson
sources: [Spring MVC: DispatcherServlet](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet.html) | [Spring MVC: Special bean types](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet/special-bean-types.html)
check: front controller pattern | HandlerMapping

## Answer
The request first passes the servlet filters, and Spring Security is one of them. Then it reaches the `DispatcherServlet`, the single entry point of Spring MVC, which finds the controller method for the URL and prepares its parameters. If there is a JSON body, Jackson turns it into a Java object. After the method has run, its return value is turned back into JSON. If something throws an exception, an exception resolver creates the error response.

Knowing this path helps me to find errors. If the JSON contains a wrong date, my breakpoint in the controller is never reached, because Jackson failed earlier and the client already got a 400. If the error comes from a filter, `@ControllerAdvice` does not see it, because filters run before the `DispatcherServlet`.

The same picture explains filters and interceptors. A filter sees every request, so I use it for security and trace IDs. An interceptor runs inside Spring MVC and knows which controller method will be called.

## Simple
The `DispatcherServlet` is the reception desk. Every visitor goes there first, and the desk sends each one to the right room.

## Example
A request body with an invalid date never reaches the controller. The converter throws `HttpMessageNotReadableException`, which becomes a 400. That explains why a breakpoint in the controller is never hit.

## Mistakes
- Expecting `@ControllerAdvice` to catch an exception from a filter. The filter runs before the `DispatcherServlet`.

## Follow-ups
### Filter or interceptor?
A filter belongs to the servlet container and sees every request. It suits security, compression and trace IDs. An interceptor runs inside Spring MVC and knows which controller method was chosen.
### What does @RestController change?
It combines `@Controller` with `@ResponseBody`, so the return value is written to the body instead of being read as a view name.

# Which HTTP methods are idempotent, and how do you make a POST safe to retry?
id: idempotency
subtopic: API design
difficulty: 3
levels: mid, senior
type: scenario
keywords: idempotency key, unique constraint, double payment, prevent duplicate, GET, PUT, DELETE, duplicate, retry, same response, timeout
sources: [RFC 9110: Idempotent methods](https://www.rfc-editor.org/rfc/rfc9110.html#name-idempotent-methods) | [Stripe: Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
check: PUT, DELETE, and safe request methods are idempotent | idempotency for safely retrying requests

## Answer
Idempotent means that sending a request twice has the same effect as sending it once. GET, HEAD, PUT and DELETE are idempotent, POST is not, and PATCH may not be.

To make a payment POST safe, the client sends a unique key with it. I save that key in the database with a unique constraint and return the saved result when the same key comes again. The hard part is two equal requests at the same moment. If I first check whether the key exists and insert it later, both can pass the check. I therefore insert the key first, and the constraint lets only one of them win. I also save a hash of the request, so that the same key with a different amount is refused.

If I call an outside payment provider, I send it the same key, because my database cannot undo a charge made there. I keep the keys longer than any client retries, for example a day. Message consumers need the same idea, since a message can arrive twice.

## Simple
Pressing the lift button twice still calls the lift only once. The key gives a payment the same behavior: the second request is recognized as the same payment.

## Example
A mobile app sends a payment, the network fails, and it does not know whether the payment went through. With the same key on the retry, both cases are handled correctly.

## Internals
The hard part is two identical requests at the same time. Inserting the key first lets the unique constraint choose one winner. The other gets 409, or waits for the first result. I also store a hash of the request, so that a reused key with different data is rejected.

If an outside provider takes the money, there is one more gap: my service can crash after the charge but before it saves the result. So I save the key as "started" first, send the same key to the provider, and then save the result. After a crash I ask again with the same key. Providers such as Stripe and Adyen support this.

## Mistakes
- Thinking that a database transaction also covers the payment provider. A rollback does not give the money back.
- Checking "does the key exist?" and inserting it later. Two requests can both pass the check.
- Believing that idempotent means the same response. A second DELETE may return 404, but the effect is the same.

## Follow-ups
### How long do you keep the keys?
Longer than any client will retry, often 24 hours, and then delete them with a scheduled job.
### Does the same apply to message consumers?
Yes. Most brokers deliver at least once, so a consumer should store the IDs of processed messages or make its update naturally repeatable.

# What is the difference between PUT and PATCH?
id: put-vs-patch
subtopic: API design
difficulty: 1
levels: junior, mid
type: comparison
keywords: replace, partial, full, null, missing, merge patch, idempotent, fields
sources: [RFC 9110: PUT](https://www.rfc-editor.org/rfc/rfc9110.html#name-put) | [RFC 5789: PATCH](https://www.rfc-editor.org/rfc/rfc5789.html) | [RFC 7396: JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396.html)
check: PATCH is neither safe nor idempotent | Null values in the merge patch are given special meaning to indicate the removal of existing values in the target

## Answer
PUT replaces the whole resource, so a field that I leave out is removed or reset. PATCH changes only the fields that I send. PUT is always idempotent, while PATCH may not be.

In Java, PATCH has a practical problem. "The field was not sent" and "the field was sent as null" both become null in a normal DTO, so I cannot tell them apart. I solve this with JSON Merge Patch on a `JsonNode`, or with a separate endpoint for each change, such as one for the address.

PUT has a different risk. If two people open the same customer and change different fields, the second PUT overwrites the first change without any warning. I prevent that with a version: the client sends an `ETag` back in the `If-Match` header, and the server answers 412 if the data has changed. For business actions I use neither of the two, because `POST /orders/42/cancel` is clearer than a PATCH of the status.

## Simple
PUT: "here is the new page, throw the old one away." PATCH: "just correct this one line."

## Example
Two people edit the same customer. With PUT, the second save overwrites the first person's change to another field. An `ETag` with `If-Match` detects this and returns 412.

## Alternatives
For a business action, a specific endpoint such as `POST /orders/42/cancel` is clearer than a PATCH of the status. It also makes the rules easy to enforce.

## Mistakes
- Copying every non-null field from the DTO to the entity. The client can then never clear a value.

## Follow-ups
### Can PUT create a resource?
Yes, when the client chooses the ID. The response is then 201. If the server chooses the ID, use POST.
### Which status code fits a successful update?
200 with the new state, or 204 without a body.

# How do you design pagination for a large collection?
id: pagination
subtopic: API design
levels: mid, senior
type: comparison
keywords: offset, cursor, keyset, index, stable order, count, limit, slice, duplicates
sources: [Spring Data JPA: Paging, large results and limiting](https://docs.spring.io/spring-data/jpa/reference/repositories/query-methods-details.html) | [PostgreSQL: LIMIT and OFFSET](https://www.postgresql.org/docs/current/queries-limit.html)
check: The rows skipped by an OFFSET clause still have to be computed inside the server; therefore a large OFFSET might be inefficient | Keyset-based

## Answer
The simple way is offset pagination with a page number and a size, which lets users jump to any page. The database still reads all the rows it skips, though, so far pages get slow. If rows are added in the meantime, items can also move to another page.

For big data I use keyset pagination, which means "give me 50 orders after this date and ID". In SQL that is `WHERE (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT 50`. With an index it stays fast at any depth, but there are no page numbers. The ID is important here, because two orders with the same time could otherwise appear twice or get lost between two pages.

Both ways need a fixed sort order and a maximum page size. The total count is often the slowest part, so I leave it out or show "more than 1,000". In Spring Data, `Page` runs this extra count query and `Slice` does not. For an admin page with little data, offset is completely fine.

## Simple
Offset: count 10,000 pages from the start every time. Keyset: put a bookmark where you stopped and continue from there.

## Code
```sql
SELECT * FROM orders
WHERE (created_at, id) < (:lastCreatedAt, :lastId)
ORDER BY created_at DESC, id DESC
LIMIT 50;      -- uses an index on (created_at, id)
```

## Internals
In Spring Data, `Page` runs an extra count query. `Slice` only checks whether there is a next page. The scroll API with `KeysetScrollPosition` supports keyset pagination directly.

## Mistakes
- Sorting by a column that is not unique. Rows with the same value can appear twice or not at all.
- Letting the client ask for `size=100000`.

## Follow-ups
### Why is the total count a problem?
On a large table with filters, counting can cost more than reading the page. I leave it out, cache it, or show "more than 1,000".
### What does the client get as a cursor?
An opaque string that encodes the last sort values. Because clients cannot read it, I can change its content later.

# How do you validate input in a REST API?
id: request-validation
subtopic: Validation
difficulty: 1
levels: junior, mid
keywords: valid, notnull, size, 400, MethodArgumentNotValidException, business rule, groups, constraint
sources: [Spring MVC: Validation](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-validation.html) | [Spring Framework: Java Bean Validation](https://docs.spring.io/spring-framework/reference/core/validation/beanvalidation.html)
check: MethodArgumentNotValidException

## Answer
I put annotations such as `@NotBlank` and `@Positive` on the request DTO, and `@Valid` on the controller parameter. If the input is wrong, the client gets a 400 before my code runs, and a central handler returns the list of wrong fields.

These annotations only check the form of the data. Business rules, such as "this email must not be in use", belong in the service. Even that check is not enough for uniqueness, because two requests can arrive together, so only a unique constraint in the database is really safe.

Three mistakes are common. People forget `@Valid` on a nested object, and then its rules are ignored. They forget the validation starter, and then nothing is checked at all. And they use the JPA entity as the request body, so that a client can send `role: ADMIN` and we save it. For this reason I always use a separate DTO with only the allowed fields.

## Simple
The annotations check that the form is filled in correctly. The service checks that the content makes sense.

## Code
```java
record CreateOrder(@NotBlank String customerId,
                   @NotEmpty @Size(max = 100) List<@Valid Line> lines) {}
record Line(@NotBlank String sku, @Positive int quantity) {}

@PostMapping("/orders")
ResponseEntity<OrderView> create(@Valid @RequestBody CreateOrder body) { /* ... */ }
```

## Mistakes
- Forgetting `@Valid` on nested objects. Their annotations are then ignored.
- Leaving out the validation starter. The annotations are present but nothing happens.
- Using an entity as the request body. A client could set fields such as `role` or `price`. This is called mass assignment.

## Follow-ups
### How do you validate a path variable or request parameter?
Put the constraint directly on the parameter. Since Spring 6.1, controllers support this without `@Validated` on the class.
### 400 or 422?
Both are used. I choose one for invalid fields and use it everywhere. Consistency matters more than the number.

# How do you version a REST API without breaking clients?
id: api-versioning
subtopic: API design
difficulty: 3
levels: senior
type: scenario
keywords: backward compatible, additive, path, header, deprecate, sunset, contract, tolerant, usage
sources: [Spring MVC: API versioning](https://docs.spring.io/spring-framework/reference/web/webmvc-versioning.html) | [RFC 8594: The Sunset header](https://www.rfc-editor.org/rfc/rfc8594.html)
check: API Versioning | Sunset

## Answer
I avoid a new version for as long as I can. Adding an optional field or a new endpoint does not break anybody, provided that clients ignore fields they do not know. Only for a real breaking change do I publish a new version, usually in the path, such as `/v2/orders`, because that is easy to see and to test.

It is important to know what breaks a client. Removing or renaming a field, changing its type and making an optional input required are all breaking changes, and even a stricter validation can break somebody. To notice this early, I compare the new OpenAPI file with the old one in the build, or use contract tests.

Both versions use the same service code, and only the DTOs differ. I announce an end date and check who still uses the old version before I switch it off. I do not keep many old versions alive, because each one has to be tested and fixed.

## Simple
Adding a door is fine. Moving a door breaks things for everybody who uses it. So keep the old door open until all have moved to the new one.

## Alternatives
- A header or media type keeps URLs stable but is harder to test in a browser and to cache.
- Spring Framework 7 and Spring Boot 4 have built-in support for versions in the path, a header, a parameter or the media type.

## Mistakes
- Treating "we only renamed a field" as a small change. It breaks every client that reads it.
- Keeping five versions alive because nobody measures their use.

## Follow-ups
### Which changes are breaking?
Removing or renaming a field, changing its type or meaning, making an optional input required, and adding stricter validation.
### How do you notice a breaking change before the release?
With contract tests, or a tool in the build that compares the new OpenAPI file with the published one.

# RestTemplate, WebClient, RestClient: which do you use to call another service?
id: rest-clients
subtopic: Clients
levels: mid, senior
type: comparison
keywords: blocking, reactive, fluent, timeout, RestClient, maintenance, interface, HttpExchange, pool
sources: [Spring Framework: REST clients](https://docs.spring.io/spring-framework/reference/integration/rest-clients.html) | [Spring Boot: Calling REST services](https://docs.spring.io/spring-boot/reference/io/rest-client.html)
check: synchronous client with a fluent API | As of Spring Framework 7.0, RestTemplate is deprecated in favor of RestClient

## Answer
For normal blocking code I use `RestClient`, which came with Spring 6.1. For reactive applications or streaming I use `WebClient`. `RestTemplate` still works in old code, but it is deprecated since Spring 7, so I do not use it in new code. If there are many endpoints, I write an interface with `@HttpExchange`, and Spring creates the code for it.

Whichever client I choose, the timeouts are the most important part. Without a read timeout, one service that hangs can block all my threads, and then my service is down too. I also create the client once and reuse it, so that it can keep its connections open.

I do not add WebFlux only to use `WebClient` with `block()`, because `RestClient` does that job. For tests I use `MockRestServiceServer` in the simple cases, and WireMock when I want to see how my code reacts to slow or broken answers.

## Simple
New normal code: `RestClient`. Reactive code: `WebClient`. Old code: `RestTemplate`. And never without a timeout.

## Code
```java
Customer customer = restClient.get()
    .uri("/customers/{id}", id)
    .retrieve()
    .onStatus(status -> status.value() == 404, (req, res) -> {
        throw new CustomerNotFoundException(id);
    })
    .body(Customer.class);
```

## Mistakes
- Calling the remote service with no read timeout. When it hangs, all your request threads hang with it.
- Creating a new client for each request. The connection pool is then never reused.
- Adding WebFlux only to use `WebClient` with `block()`. `RestClient` does that job.

## Follow-ups
### How do you test code that calls another service?
With `MockRestServiceServer` or `@RestClientTest` for the client class, and with WireMock when I also want to test timeouts and broken responses.
### What else protects you from a slow dependency?
A circuit breaker, a limit on concurrent calls, and a fallback. Retries only for operations that are safe to repeat, with growing pauses and some randomness.
