---
technology: Spring and Spring Boot
topic: Spring Boot auto-configuration
checked: 2026-12-15
---
# How does Spring Boot auto-configuration work?
id: auto-configuration
subtopic: Internals
levels: mid, senior
keywords: EnableAutoConfiguration, AutoConfiguration.imports, conditional, classpath, missing bean, starter, back off
sources: [Spring Boot: Auto-configuration](https://docs.spring.io/spring-boot/reference/using/auto-configuration.html) | [Spring Boot: Creating your own auto-configuration](https://docs.spring.io/spring-boot/reference/features/developing-auto-configuration.html)
check: Auto-configuration is non-invasive | META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports

## Answer
`@SpringBootApplication` switches on auto-configuration. At startup, Boot reads a list of configuration classes from each library, in a file called `AutoConfiguration.imports`. Each class has conditions, and only the ones that match create beans. When I add the JPA starter and a database driver, I therefore get a data source without writing any code.

The most important condition is `@ConditionalOnMissingBean`, which asks whether I have already created such a bean myself. It works because Boot looks at my beans first and at its own configuration later. If I define my own `DataSource`, Boot uses mine, and I can replace any part without turning everything off.

It is not magic, just normal `@Configuration` classes that I can open and read. If I only want to change one value, such as the pool size, I set a property instead of replacing the whole bean. When I want to know what Boot did, I start the application with `--debug`.

## Simple
It is like moving into a furnished flat. There is a table because the flat has a dining room. If you bring your own table, theirs is taken away.

## Internals
Auto-configuration is processed after your own beans are defined. That is why `@ConditionalOnMissingBean` can see whether you have already provided one. Until Spring Boot 2.6 the list was in `spring.factories`. The new file arrived in 2.7, and since 3.0 it is the only one used for this.

## Mistakes
- Describing it as magic or code generation. These are ordinary `@Configuration` classes with conditions, and you can read their source.
- Replacing a whole auto-configured bean just to change one value that has a property.

## Follow-ups
### What does @SpringBootApplication contain?
`@SpringBootConfiguration`, `@EnableAutoConfiguration` and `@ComponentScan` for the package of the main class and everything below it.
### What is a starter?
A dependency that contains little or no code and brings in a tested set of libraries. The auto-configuration then reacts to those libraries on the classpath.

# An expected bean is missing, or the wrong one is active. How do you debug auto-configuration?
id: debug-auto-configuration
subtopic: Troubleshooting
levels: mid, senior
type: scenario
keywords: debug, conditions evaluation report, actuator, exclude, positive matches, negative matches, beans
sources: [Spring Boot: Auto-configuration](https://docs.spring.io/spring-boot/reference/using/auto-configuration.html) | [Spring Boot Actuator API: Conditions](https://docs.spring.io/spring-boot/api/rest/actuator/conditions.html)
check: start your application with the --debug switch | conditions

## Answer
I start the application with `--debug`. Boot then prints a report that shows for every auto-configuration whether it was used and why, for example "did not find required class". On a running system, the actuator endpoints `conditions` and `beans` show the same information.

The usual causes are a missing dependency, a setting that switches something off, or my own bean that replaces Boot's. A common example is the error "Failed to configure a DataSource" in a service that has no database. Usually a shared library brought in the JPA starter. I could exclude the auto-configuration, but removing the dependency is better, because the unused libraries go away too.

If a setting has a strange value, the `env` endpoint shows where it comes from. These endpoints tell a lot about the inside of the system, so I never open them to the internet.

## Simple
Start with `--debug`, and Boot tells you what it switched on, what it did not, and why.

## Code
```java
@SpringBootApplication(exclude = DataSourceAutoConfiguration.class)
```

## Example
A service without a database fails to start with "Failed to configure a DataSource". A shared library brought in the JPA starter. Removing that dependency is better than excluding the auto-configuration, because the unused libraries go away too.

## Mistakes
- Exposing the `beans`, `env` or `conditions` endpoint to the internet. They describe the inside of your system.

## Follow-ups
### How do you find where a property value comes from?
The actuator `env` endpoint shows every property source in order. Values are hidden by default.
### What does a failure analyzer do?
It turns a known startup exception into a readable description with a suggested action, such as "port 8080 was already in use".

# In what order does Spring Boot apply configuration sources?
id: property-precedence
subtopic: Configuration
levels: mid
keywords: command line, environment variable, application.yml, profile, override, outside jar, later, test
sources: [Spring Boot: Externalized configuration](https://docs.spring.io/spring-boot/reference/features/external-config.html)
check: Later property sources can override the values defined in earlier ones

## Answer
A later source wins over an earlier one. From weakest to strongest, the order I remember is: defaults in the code, `application.yml` inside the JAR, the file for the profile, the same files outside the JAR, environment variables, Java system properties, and command-line arguments. Test settings win over all of them.

The idea behind it is that one build can run in every environment, and only the settings from outside are different. I should never need a separate build for production.

I think of this order when a setting "does not work". For example, I change a timeout in `application-prod.yml` and nothing happens, because the deployment sets the same value as an environment variable, and that one wins. The `env` endpoint shows me both. In the variable name, dots become underscores and dashes are removed, so `payment.max-retries` becomes `PAYMENT_MAXRETRIES`. I do not put passwords on the command line, because other people on the machine can see them.

## Simple
The closer a setting is to the start command, the stronger it is. What you type on the command line beats what is packed in the JAR.

## Example
A timeout in `application-prod.yml` has no effect in production. The deployment also sets `PAYMENT_TIMEOUT` as an environment variable, and that wins. The `env` endpoint shows both values and their sources.

## Mistakes
- Building a different artifact for each environment. You then deploy something you have not tested.
- Putting a secret in a command-line argument, where it is visible in the process list.

## Follow-ups
### How do you write a nested property as an environment variable?
Replace dots with underscores, remove dashes and use upper case: `payment.max-retries` becomes `PAYMENT_MAXRETRIES`.
### What is spring.config.import for?
It loads extra configuration, such as a config server or a folder of mounted secret files (`configtree:/etc/secrets/`).

# How would you write your own Spring Boot starter for a company library?
id: custom-starter
subtopic: Extension
difficulty: 3
levels: senior
type: scenario
keywords: AutoConfiguration, ConditionalOnMissingBean, imports, properties, optional, ApplicationContextRunner, naming
sources: [Spring Boot: Creating your own auto-configuration](https://docs.spring.io/spring-boot/reference/features/developing-auto-configuration.html)
check: ApplicationContextRunner | do not start your module names with spring-boot

## Answer
I write a class with `@AutoConfiguration` that creates the beans, and list it in the `AutoConfiguration.imports` file. Each bean gets `@ConditionalOnMissingBean`, so that a team can replace it with its own. The settings go into a `@ConfigurationProperties` class with good defaults.

The name starts with our company name, such as `acme-audit-spring-boot-starter`, because names that start with `spring-boot` are reserved. I test the conditions with `ApplicationContextRunner`, which starts a small context with different settings. The configuration class must not be found by the normal component scan, or the conditions do not work correctly.

Before I write a starter, I ask whether we need one. It makes sense for things that every service uses in the same way, such as audit logging, tracing or security settings. If only two services share the code, a simple library is enough. A mistake in a starter reaches all teams at once, so I version it carefully and keep business logic out of it.

## Simple
You pack ready-made beans into a library. A team adds the library, and it just works. If they want something different, they define their own bean.

## Code
```java
@AutoConfiguration
@ConditionalOnClass(AuditClient.class)
@EnableConfigurationProperties(AuditProperties.class)
public class AuditAutoConfiguration {
    @Bean
    @ConditionalOnMissingBean
    AuditClient auditClient(AuditProperties props) { return new AuditClient(props.url()); }
}
```

## Cons
- Every service that uses it depends on your release cycle. A breaking change reaches many teams at once.

## Mistakes
- Letting component scanning pick up the configuration class. It must be loaded only through the imports file, or the order and conditions do not work.
- Putting business logic in a shared starter.

## Follow-ups
### When is a starter not worth it?
When only one or two services need it. A plain library with one `@Import` is easier to understand.
### How do you help users discover the properties?
Add the `spring-boot-configuration-processor`. It generates metadata, so that IDEs can complete and describe each property.

# What is the difference between Spring and Spring Boot?
id: spring-vs-spring-boot
subtopic: Basics
difficulty: 1
levels: junior, mid
type: comparison
keywords: framework, auto-configuration, starter, embedded server, dependency versions, actuator, jar, defaults
sources: [Spring Boot documentation](https://docs.spring.io/spring-boot/index.html) | [Spring Boot: Build systems and starters](https://docs.spring.io/spring-boot/reference/using/build-systems.html)
check: stand-alone, production-grade Spring-based applications | Starters are a set of convenient dependency descriptors

## Answer
Spring is the framework itself: the container with dependency injection, Spring MVC, transactions and data access. Spring Boot is built on top of it and makes it quick to start and to run. It does not replace Spring, because the same framework works underneath.

Boot adds four main things. Auto-configuration creates the usual beans when a library is there and I have not made my own. Starters bring libraries whose versions fit together, so I do not have to search for the right Jackson version. The web server is part of the application, so I start one JAR with `java -jar` instead of installing a Tomcat. And Actuator gives me health checks and metrics for production.

Without Boot, I would have to configure the `DispatcherServlet`, the data source, the transaction manager and the server myself. The price is that many things happen on their own, so when something does not work I must know where to look, for example in the `--debug` report. I would also point out that Boot makes development faster, not the running application.

## Simple
Spring is the engine and all the parts. Spring Boot is the finished car with good standard settings. You can still change every part.

## Mistakes
- Saying that Spring Boot is a different framework that replaces Spring.
- Saying that it generates code. It creates beans at startup, under certain conditions.

## Follow-ups
### Can you use another server than Tomcat?
Yes. I exclude the Tomcat starter and add the one for Jetty.
### How do you run Spring Boot without a web server?
I leave out the web starter, or set `spring.main.web-application-type=none`. This fits batch jobs.
