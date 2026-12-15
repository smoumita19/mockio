---
technology: Spring and Spring Boot
topic: Testing
checked: 2026-12-15
---
# How do you decide between unit tests, slice tests and full integration tests?
id: test-types
subtopic: Strategy
levels: mid, senior
type: comparison
keywords: unit, WebMvcTest, DataJpaTest, SpringBootTest, fast, slice, context, pyramid, confidence
sources: [Spring Boot: Testing Spring Boot applications](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)
check: @DataJpaTest | @WebMvcTest

## Answer
I test business logic with plain unit tests, which do not start Spring and run in milliseconds. Slice tests start only one part of Spring: `@WebMvcTest` checks URLs, validation, JSON and security rules, and `@DataJpaTest` checks queries. A few `@SpringBootTest` tests check the main flows from the request to the database.

The idea is to test each risk with the cheapest test that can really find the problem. For a price calculation with ten rules, I write about twenty unit tests, one web test for the error format, and one full test that places an order. If I tested all rules over HTTP, the tests would be slow and an error would be hard to understand.

I do not replace the repository with a mock and then believe that the SQL is tested, because only a real database can show that. For this I use Testcontainers. I also test what the code does and not how it does it, since otherwise every refactoring breaks the tests.

## Simple
Many small fast tests, some medium ones for the web and the database, and only a few big ones that start everything.

## Example
For a price calculation with ten rules I write twenty unit tests, one web test for the error format, and one full test that places an order. Testing all rules through HTTP would be slow and hard to understand when it fails.

## Mistakes
- Using `@SpringBootTest` for everything. The build gets slow, and people stop running it.
- Mocking the repository and believing that the query is tested.
- Testing how the code works instead of what it does. Every refactoring then breaks the tests.

## Follow-ups
### What does @SpringBootTest start by default?
The whole context with a mock web environment and no real port. `webEnvironment = RANDOM_PORT` starts a real server.
### What do you think about coverage targets?
Low coverage shows untested code, but high coverage does not prove good tests. I look at whether the important rules and failure cases are covered.

# What is the difference between @Mock, @MockitoBean and @MockBean?
id: mock-vs-mockitobean
subtopic: Mocks
levels: mid
type: comparison
keywords: mockito, context, replace, bean, deprecated, 3.4, slice, unit, cache
sources: [Spring Framework: @MockitoBean and @MockitoSpyBean](https://docs.spring.io/spring-framework/reference/testing/annotations/integration-spring/annotation-mockitobean.html) | [Spring Boot 4.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide)
check: @MockitoBean | support has been removed in this release

## Answer
`@Mock` comes from Mockito and creates a fake object for a unit test, without Spring. `@MockitoBean` replaces a real bean inside Spring with a fake one, which I need in tests that start part of Spring, such as `@WebMvcTest`. `@MockBean` is the older version from Spring Boot. It is deprecated since Boot 3.4 and removed in Boot 4, so new code uses `@MockitoBean`.

There is a hidden cost. Spring reuses its context between test classes, but every different set of `@MockitoBean` fields needs a new one. If each test class mocks something else, the build gets very slow, so I put the common mocks into one base class.

I also do not mock everything. Simple data objects I just create, and I mock only things that are slow or outside, such as a payment service. If a test has more mock setup than checks, the class under test probably does too much.

## Simple
`@Mock`: a fake for a test without Spring. `@MockitoBean`: a fake that Spring uses in place of the real bean.

## Code
```java
@WebMvcTest(OrderController.class)
class OrderControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean OrderService orders;

    @Test
    void unknownOrderGives404() throws Exception {
        when(orders.find(42L)).thenThrow(new OrderNotFoundException(42L));
        mvc.perform(get("/orders/42")).andExpect(status().isNotFound());
    }
}
```

## Mistakes
- Mocking value objects or data classes. Creating a real one is simpler and tests more.
- Using a different set of mocked beans in every test class. Spring starts a new context for each combination.

## Follow-ups
### What is a spy?
A wrapper around a real object that records calls and lets you replace single methods. If I need one often, the class probably does too much.
### Mock or fake?
A mock checks interactions. A fake is a small working version, such as a repository backed by a map. Fakes often give tests that are less tied to the implementation.

# Why do you test against a real database with Testcontainers instead of H2?
id: testcontainers
subtopic: Integration
levels: mid, senior
type: comparison
keywords: docker, postgres, dialect, migration, flyway, ServiceConnection, differences, production
sources: [Spring Boot: Testcontainers](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html)
check: @ServiceConnection

## Answer
H2 is not the database that I use in production. Its SQL, its locks and its data types are different, so a query can pass on H2 and fail on PostgreSQL. Testcontainers starts the real database in Docker just for the tests, which means that my migrations and native queries are tested too. With `@ServiceConnection`, Spring Boot sets up the connection by itself.

The cost is that every developer and the build server need Docker, and the start takes some seconds. I therefore start one container for all tests and not one for each class. I use the same version as in production and never the tag `latest`.

The tests must also be kept apart from each other. A test with `@Transactional` is rolled back at the end, which is practical but can hide errors that come only at the commit. In repository tests I call `flush()` and `clear()` before I check the result.

## Simple
Practice on the same kind of car that you will drive in the exam.

## Code
```java
@Testcontainers
@DataJpaTest                     // before Boot 3.4, also add @AutoConfigureTestDatabase(replace = NONE)
class OrderRepositoryTest {
    @Container @ServiceConnection
    static PostgreSQLContainer<?> db = new PostgreSQLContainer<>("postgres:17");
}
```

## Cons
- It needs Docker on every machine and in the build system.
- The start takes a few seconds. Sharing one container between all test classes keeps this small.

## Mistakes
- Starting a new container for every test class.
- Using the `latest` tag. The tests then change without a commit.

## Follow-ups
### How do you keep tests independent of each other?
Tests that run in a transaction are rolled back afterwards. Tests with real HTTP calls commit, so I clean the tables before each test or use unique data.
### What can a rolled-back test hide?
Errors that appear only at flush or commit, such as constraint violations, and lazy loading problems, because the session stays open. I call `flush()` and `clear()` in repository tests.

# The test suite takes 20 minutes. How do you make it faster?
id: slow-tests
subtopic: Strategy
difficulty: 3
levels: senior
type: scenario
keywords: context caching, DirtiesContext, MockitoBean, parallel, measure, slice, shared container, sleep
sources: [Spring Framework: Context caching](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html)
check: @DirtiesContext | context is cached

## Answer
First I measure which tests are slow and how often Spring starts, because starting Spring is usually the slow part. Spring keeps a started context and uses it again when the next test has the same setup. Each different set of mocked beans, profiles or properties starts a new one, and so does `@DirtiesContext`.

A short calculation shows the effect. With 35 different contexts that need 12 seconds each, we wait 7 minutes just for starting Spring, while 4 shared ones take less than a minute. I therefore use a few shared setups and one shared database container, and turn logic tests into plain unit tests. The debug log of the context cache shows me how many contexts there are.

After that I run tests in parallel, with separate data for each test, and replace `Thread.sleep` with Awaitility. Tests that fail only sometimes are bugs for me. I look for the cause and do not just run them again, because otherwise nobody trusts the tests any more.

## Simple
Starting Spring is the slow part. Make the tests share one start instead of starting it again and again.

## Example
A project has 60 test classes and starts 35 contexts of 12 seconds each, which is 7 minutes. A shared base class with the common mocks brings it down to 4 contexts, which is less than a minute.

## Internals
The cache holds 32 contexts by default, and the oldest is closed when it is full. Debug logging for `org.springframework.test.context.cache` shows the hits and misses.

## Mistakes
- Splitting the suite across more machines before looking for the waste.
- Deleting slow tests without asking which risk they cover.

## Follow-ups
### How do you deal with flaky tests?
I treat them as bugs. I separate them, so that they do not block others, and fix the cause: shared data, timing or order. Automatic repetition only hides the problem.
### What must be true before tests can run in parallel?
No shared mutable state: unique data for each test, random ports, and no static fields that tests change.
