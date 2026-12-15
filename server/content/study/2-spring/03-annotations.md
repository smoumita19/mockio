---
technology: Spring and Spring Boot
topic: Annotations
checked: 2026-12-15
---
# What is the difference between @Component, @Service, @Repository and @Controller?
id: stereotype-annotations
subtopic: Stereotypes
difficulty: 1
levels: junior, mid
type: comparison
keywords: component, scanning, exception translation, DataAccessException, intent, layer, RestController, ResponseBody
sources: [Spring Framework: Classpath scanning and managed components](https://docs.spring.io/spring-framework/reference/core/beans/classpath-scanning.html)
check: are specializations of @Component | automatic exception translation

## Answer
All of them tell Spring to create a bean from the class. `@Service`, `@Repository` and `@Controller` are special forms of `@Component` that show which layer the class belongs to.

`@Service` adds nothing else, but the others do. `@Repository` turns database errors into Spring's own `DataAccessException` types, so the service can catch `DuplicateKeyException` without knowing which database is below. `@Controller` marks a class that handles web requests, and `@RestController` also writes the return value straight into the response, usually as JSON.

They are therefore not fully interchangeable. If I write `@Component` on a controller, Spring MVC ignores its URLs. Test slices use the names too, so `@WebMvcTest` loads controllers but not services. For a Spring Data interface I do not need `@Repository`, because it already has the error translation.

## Simple
They are job titles. All are employees (`@Component`), but the title tells you who works in the shop, in the office or in the store room.

## Internals
Because the annotations carry meaning, tools can use them. Test slices such as `@WebMvcTest` load controllers but not services, and an AOP pointcut or an ArchUnit rule can target one layer.

## Mistakes
- Saying they are completely interchangeable. Using `@Component` on a controller means that its mappings are ignored.
- Adding `@Repository` to a Spring Data interface. It already gets the exception translation.

## Follow-ups
### Why does exception translation matter?
The service can handle `DuplicateKeyException` without knowing whether JDBC, Hibernate or a certain database reported it.
### Can you write your own stereotype?
Yes. Put `@Component` on your own annotation. This is called a meta-annotation, and `@RestController` is built the same way.

# What is special about @Configuration compared with @Component for @Bean methods?
id: configuration-proxy
subtopic: Configuration
difficulty: 3
levels: mid, senior
keywords: cglib, proxyBeanMethods, full, lite, singleton, subclass, method call, twice
sources: [Spring Framework: Basic concepts of @Bean and @Configuration](https://docs.spring.io/spring-framework/reference/core/beans/java/basic-concepts.html) | [Spring Framework: Using the @Configuration annotation](https://docs.spring.io/spring-framework/reference/core/beans/java/configuration-annotation.html)
check: All @Configuration classes are subclassed at startup-time with CGLIB

## Answer
Spring creates a special subclass of a `@Configuration` class. When one `@Bean` method calls another, the subclass steps in and returns the bean that already exists. In a plain `@Component` it is a normal Java call, so I get a second object by mistake.

A data source shows why this is dangerous. If two bean methods call `dataSource()` in a `@Configuration` class, both get the same pool. In a plain `@Component`, each call creates a new connection pool that nobody closes. The application seems to work, but the database has far too many connections.

I avoid the question completely by taking the other bean as a method parameter instead of calling its method. Then I can also use `@Configuration(proxyBeanMethods = false)`, which starts a little faster and which Spring Boot uses for its own configuration. Without that setting, the class and its `@Bean` methods must not be final, because Spring has to extend them.

## Simple
In a `@Configuration` class, calling a bean method twice gives you the same object. In a plain `@Component`, it gives you two.

## Code
```java
@Configuration
class DataConfig {
    @Bean DataSource dataSource() { return new HikariDataSource(config()); }

    @Bean JdbcTemplate bad()  { return new JdbcTemplate(dataSource()); }       // relies on the proxy
    @Bean JdbcTemplate good(DataSource dataSource) { return new JdbcTemplate(dataSource); }
}
```

## Mistakes
- Making a `@Configuration` class or its `@Bean` methods final. CGLIB cannot override them, and Spring reports an error.

## Follow-ups
### What could go wrong in lite mode?
Calling `dataSource()` from two bean methods creates two extra connection pools that Spring does not manage or close.
### Where does Spring Boot itself use proxyBeanMethods = false?
In its auto-configuration classes, to save startup time and memory.

# @Value or @ConfigurationProperties: which do you use for configuration?
id: value-vs-configurationproperties
subtopic: Configuration
levels: mid
type: comparison
keywords: type-safe, validation, prefix, relaxed binding, group, record, startup, duration
sources: [Spring Boot: Externalized configuration](https://docs.spring.io/spring-boot/reference/features/external-config.html)
check: Relaxed binding | we recommend you group them in a POJO annotated with @ConfigurationProperties

## Answer
I use `@ConfigurationProperties` for settings that belong together, because it puts them into one class with proper types. It turns `500ms` into a `Duration`, for example, and can check all values at startup. `@Value` is fine for one single setting, but with many of them the names are spread over the whole code.

The check at startup is the biggest benefit for me. With `@Validated` and `@NotNull` on the class, a missing setting stops the application during the deployment. Without a check, the first customer may be the one who finds the mistake.

I can use a record, so that the settings cannot change later. The names are flexible as well: `payment.max-retries` in the file and `PAYMENT_MAXRETRIES` as an environment variable fill the same field. Passwords do not belong in the file in Git, so they come from a secret store or from the environment.

## Simple
`@Value` reads one setting. `@ConfigurationProperties` reads a whole group into one object and checks it.

## Code
```java
@Validated
@ConfigurationProperties("payment")
public record PaymentProperties(
    @NotNull URI url,
    @DefaultValue("500ms") Duration timeout,
    @Min(0) @Max(5) int retries) {}
```
```yaml
payment:
  url: https://pay.example.com
  timeout: 800ms
  retries: 2
```

## Internals
Relaxed binding means that `payment.max-retries`, `payment.maxRetries` and the environment variable `PAYMENT_MAXRETRIES` all bind to `maxRetries`. The class is registered with `@ConfigurationPropertiesScan` or `@EnableConfigurationProperties`.

## Mistakes
- Leaving out validation, so a wrong setting is discovered by the first customer instead of at startup.
- Storing secrets in `application.yml` in the repository.

## Follow-ups
### What happens if a @Value property is missing?
Startup fails because the placeholder cannot be resolved, unless you give a default such as `${timeout:500}`.
### Can configuration change without a restart?
Not by default. Spring Cloud's refresh scope can do it. In Kubernetes, a rolling restart is usually simpler and safer.

# How do profiles and conditional annotations work?
id: profiles-conditionals
subtopic: Conditions
levels: mid, senior
keywords: profile, ConditionalOnProperty, ConditionalOnMissingBean, active, environment, feature flag, condition
sources: [Spring Boot: Profiles](https://docs.spring.io/spring-boot/reference/features/profiles.html) | [Spring Boot: Creating your own auto-configuration](https://docs.spring.io/spring-boot/reference/features/developing-auto-configuration.html)
check: Spring Profiles provide a way to segregate parts of your application configuration | @ConditionalOnMissingBean

## Answer
A profile is a named set of beans and settings that is active only in some environments. `@Profile("dev")` creates a bean only when `dev` is active, and `application-dev.yml` is loaded on top of the base file. Conditional annotations are more flexible, because they create a bean only if a setting has a certain value, a class is there, or another bean is missing.

To switch a feature on or off, I prefer `@ConditionalOnProperty`, because the name of the setting says what it does. A fake email sender can depend on `mail.enabled=false`, for example, and then every environment can use it.

I keep the number of profiles small, since a profile for every customer or region soon gives more combinations than anybody can test. Business code that runs only with `@Profile("prod")` is dangerous, because it runs for the first time in production. Conditions are checked only once, at startup, so a switch that must change while the application runs needs a feature flag.

## Simple
A profile says "we are in dev, so use these settings". A condition says "create this bean only if this is true".

## Example
A fake email sender for local work can use `@ConditionalOnProperty(name = "mail.enabled", havingValue = "false")`. Any environment can then use it, with no special profile.

## Mistakes
- Writing business logic that depends on `@Profile("prod")`. That code never runs before production, so it is never tested.
- Creating a profile for every customer or region. The combinations soon become impossible to test.

## Follow-ups
### How do you activate a profile?
With `spring.profiles.active`, as a property, a command-line argument or the environment variable `SPRING_PROFILES_ACTIVE`. In tests, with `@ActiveProfiles`.
### Are conditions checked again at run time?
No. They are evaluated once while the context starts. A flag that changes while the application runs needs a check in the code or a feature-flag service.
