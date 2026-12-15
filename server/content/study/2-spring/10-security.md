---
technology: Spring and Spring Boot
topic: Spring Security
checked: 2026-12-15
---
# How does Spring Security process a request?
id: security-filter-chain
subtopic: Architecture
levels: mid, senior
keywords: filter chain, SecurityFilterChain, authentication, authorization, SecurityContext, FilterChainProxy, 401, 403, AuthenticationManager
sources: [Spring Security: Architecture](https://docs.spring.io/spring-security/reference/servlet/architecture.html) | [Spring Security: Authentication architecture](https://docs.spring.io/spring-security/reference/servlet/authentication/architecture.html)
check: FilterChainProxy | SecurityContextHolder

## Answer
Spring Security is a chain of filters that runs before my controllers. One filter reads the login data, for example a token, and the `AuthenticationManager` checks it. If it is valid, Spring keeps the user in the `SecurityContext` for this request. A later filter checks whether this user may open the URL. A missing or wrong login gives 401, and a login without the right permission gives 403.

I set this up in a `SecurityFilterChain` bean, where the order of the rules is important because the first match wins. I put the open URLs first and close everything else at the end. I can also have several chains, for example one for `/api` with tokens and one for the web pages with a login form.

If a request is refused and I do not know why, I turn on the security log, which shows each filter and its decision. Older examples still extend `WebSecurityConfigurerAdapter`, but that class no longer exists since version 6.

## Simple
First guard: "who are you?" If you cannot say, 401. Second guard: "are you allowed in here?" If not, 403.

## Code
```java
@Bean
SecurityFilterChain api(HttpSecurity http) throws Exception {
    return http
        .authorizeHttpRequests(a -> a
            .requestMatchers("/actuator/health").permitAll()
            .requestMatchers("/admin/**").hasRole("ADMIN")
            .anyRequest().authenticated())
        .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults()))
        .build();
}
```

## Internals
The container knows only one filter, `DelegatingFilterProxy`, which hands over to Spring's `FilterChainProxy`. That picks the first `SecurityFilterChain` whose matcher fits the request. With several chains, the more specific one needs the lower `@Order`.

## Mistakes
- Placing a broad rule before a specific one. The first match wins.
- Still mentioning `WebSecurityConfigurerAdapter`. It was removed in Spring Security 6.

## Follow-ups
### What is the difference between hasRole and hasAuthority?
`hasRole("ADMIN")` looks for the authority `ROLE_ADMIN`. `hasAuthority` compares the exact text.
### How do you see which filter rejected a request?
Set `logging.level.org.springframework.security=TRACE` in a test environment. It logs each filter and the reason for the decision.

# How do you secure a REST API with JWT, and what are the weak points of JWT?
id: jwt-resource-server
subtopic: Tokens
difficulty: 3
levels: mid, senior
keywords: signature, issuer, expiry, jwk, resource server, revoke, refresh token, audience, claims, short-lived
sources: [Spring Security: OAuth2 resource server JWT](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html) | [RFC 7519: JSON Web Token](https://www.rfc-editor.org/rfc/rfc7519.html) | [RFC 8725: JWT best current practices](https://www.rfc-editor.org/rfc/rfc8725.html)
check: issuer-uri | Use Appropriate Algorithms

## Answer
A login server creates and signs the token, and my service only checks it. I set `issuer-uri`, and Spring then gets the public keys and checks the signature, the issuer and the expiry time. I also check the audience, which says that the token is meant for my service. Because no session is stored, it is easy to add more instances.

The weak point is that a stolen token works until it expires. If we block an employee at 10:00 and the token is valid until 10:15, they can still work for 15 minutes. Access tokens should therefore live only a few minutes, and for critical actions I check the user in the database again.

The token is signed but not encrypted, so anybody who has it can read it, and I put no secrets in it. In the browser I do not store it in `localStorage`, where injected scripts can read it, because an `HttpOnly` cookie is safer. I also use Spring's ready support instead of writing my own token filter.

## Simple
A JWT is like a signed ticket. Anybody can check the signature without calling the office. But a stolen ticket works until its date has passed.

## Internals
A JWT has a header, claims and a signature, each Base64-encoded. It is signed, not encrypted, so anyone who holds it can read it. It should contain no secrets and no more personal data than needed.

## Example
An employee is blocked at 10:00, but their token is valid until 10:15. For most systems that is acceptable. For critical actions, the service checks the user's current state in the database.

## Alternatives
- Opaque tokens with introspection: they can be revoked at once, at the cost of a call to the identity provider.
- Server-side sessions: simple and easy to revoke, and often the better choice for a single web application.

## Mistakes
- Writing your own JWT filter instead of using the resource server support.
- Storing tokens in `localStorage`, where any injected script can read them. An `HttpOnly` cookie or a backend-for-frontend is safer.

## Follow-ups
### What happens when the signing key changes?
The token header names its key. If the key is unknown, the service loads the key set again. The provider publishes the new key before it uses it.
### How do you pass the user to another service?
Forward the token if the audience allows it, or use token exchange to get one for that service. For calls without a user, use the client credentials grant.

# What is CSRF, and when can you disable the protection?
id: csrf
subtopic: Web attacks
levels: mid, senior
keywords: cookie, browser, automatically, token, SameSite, stateless, bearer, session, state-changing
sources: [Spring Security: CSRF](https://docs.spring.io/spring-security/reference/features/exploits/csrf.html)
check: Applications that use basic authentication are also vulnerable to CSRF attacks | Our recommendation is to use CSRF protection for any request that could be processed by a browser by normal users

## Answer
In a CSRF attack, a bad website makes the user's browser send a request to my site. The browser adds the session cookie by itself, so the request looks real. The defense is a secret token that the other site cannot know, and `SameSite` cookies help too.

For example, a user is logged in to their bank and opens a bad page in another tab. That page contains a hidden form that sends a transfer to the bank, and the cookie goes with it. With the protection on, the secret token is missing and the bank answers 403.

I can turn the protection off when my API accepts only a bearer token in the `Authorization` header, because the browser does not add that by itself. With cookies or HTTP Basic it does, so the protection must stay on. "We have a REST API" is therefore not a reason. What counts is how the browser proves who the user is. A GET must never change data, since it is not protected, and CORS does not stop CSRF either.

## Simple
The browser sends your cookies to a site even when another page started the request. So the site asks for a secret that only its own pages know.

## Example
Transferring money is a POST with only a session cookie. A hidden form on another site can trigger it. With CSRF protection, the request has no valid token and is rejected with 403.

## Mistakes
- Disabling it because "we use REST". What matters is how the browser sends the credentials.
- Saying that the browser never sends the `Authorization` header by itself. After a login with HTTP Basic, it does.
- Changing data in a GET request. The protection does not cover GET.

## Follow-ups
### How is CSRF different from XSS?
In XSS, the attacker's script runs inside your page. It can read the CSRF token, so XSS defeats CSRF protection.
### What does CORS have to do with it?
CORS controls which other sites may read responses with JavaScript. It is not a defense against CSRF, because a simple form request is sent anyway.

# How do you protect individual methods and make sure users see only their own data?
id: method-security
subtopic: Authorization
difficulty: 3
levels: mid, senior
type: scenario
keywords: PreAuthorize, EnableMethodSecurity, ownership, idor, query, tenant, PostAuthorize, 404
sources: [Spring Security: Method security](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html) | [OWASP API Security: Broken object level authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/)
check: @EnableMethodSecurity | Object level authorization

## Answer
A URL rule checks the role, but not whether order 42 belongs to this user. This is a very common security hole in APIs, called IDOR or broken object level authorization. The attack is simple: I am logged in, I open `/orders/42`, and then I try `/orders/43`. If I see the order of another person, the check is missing.

The best protection is to put the owner into the query, as in `findByIdAndCustomerId`, so that an order of somebody else is simply not found. I return 404 and not 403, because the caller should not learn that the order exists. For harder rules I use `@PreAuthorize`, which needs `@EnableMethodSecurity`. It works with a proxy, so it is skipped when I call the method from the same class.

Random IDs make guessing harder, but they are not a protection, because they appear in links and logs. Hiding a button is not security either. I always write a test in which user A asks for the data of user B.

## Simple
A hotel guest may open a room, but only their own room. Checking "is this a guest?" is not enough.

## Code
```java
@PreAuthorize("hasRole('SUPPORT') or @orderAccess.isOwner(#orderId, authentication)")
public OrderView find(Long orderId) { /* ... */ }
```

## Alternatives
In a system with several tenants, row-level security in the database or a Hibernate filter adds the tenant to every query, so that one forgotten condition does not expose data.

## Mistakes
- Hiding a button in the user interface and calling that security.
- Using `@PostAuthorize` on a method that changes data. The change has already happened, and only a transaction can undo it.
- Relying on UUIDs alone. They are hard to guess, but they leak through logs and links.

## Follow-ups
### 403 or 404 for another user's order?
404 reveals less, because the caller does not learn that the order exists.
### Does @PreAuthorize work for calls inside the same class?
No. It uses a proxy, so an internal call bypasses it.

# How should passwords be stored?
id: password-storage
subtopic: Authentication
difficulty: 1
levels: junior, mid
keywords: bcrypt, argon2, salt, slow, hash, DelegatingPasswordEncoder, work factor, upgrade
sources: [Spring Security: Password storage](https://docs.spring.io/spring-security/reference/features/authentication/password-storage.html) | [OWASP: Password storage cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
check: DelegatingPasswordEncoder | Argon2id

## Answer
I never store the password itself, and I do not encrypt it, because encryption can be reversed. I store a hash made by a slow algorithm such as bcrypt or Argon2, with a different random salt for each user. The salt makes two equal passwords look different.

A fast algorithm such as SHA-256 is the wrong choice, because a graphics card can try billions of passwords per second with it. With bcrypt only a tiny part of that is possible. I measure the time on our server and choose the strength so that one check takes some hundred milliseconds. Slow hashing can also be used to attack us, so I limit the number of login attempts.

In Spring I use the `DelegatingPasswordEncoder`, which saves the name of the algorithm with each hash. I can then move to a better one later and renew old hashes at the next login, when we have the password for a moment. I also make sure that the login request never appears in the logs.

## Simple
Keep only a fingerprint of the password, never the password. You can check a fingerprint, but you cannot turn it back into the person.

## Code
```java
PasswordEncoder encoder = PasswordEncoderFactories.createDelegatingPasswordEncoder();
String stored = encoder.encode(rawPassword);        // {bcrypt}$2a$10$...
boolean ok = encoder.matches(rawPassword, stored);
```

## Mistakes
- Using SHA-256. It is fast, so a graphics card can try billions of guesses per second.
- Logging request bodies on the login endpoint.

## Follow-ups
### How do you upgrade old hashes?
At the next successful login, the plain password is available for a moment. If `upgradeEncoding` says the hash is outdated, I create a new one. Spring does this automatically when a `UserDetailsPasswordService` exists.
### How do you choose the bcrypt strength?
I measure it on the production hardware and aim for about a second per check or somewhat less. I also limit login attempts, because slow hashing can be abused to overload the CPU.

# What is CORS, and how do you configure it in Spring Boot?
id: cors
subtopic: Web attacks
difficulty: 2
levels: mid, senior
keywords: origin, browser, preflight, OPTIONS, allowed origins, header, same-origin policy, credentials, frontend
sources: [Spring Framework: CORS](https://docs.spring.io/spring-framework/reference/web/webmvc-cors.html) | [Spring Security: CORS](https://docs.spring.io/spring-security/reference/servlet/integrations/cors.html)
check: browsers prohibit AJAX calls to resources outside the current origin | CORS must be processed before Spring Security

## Answer
A browser does not let JavaScript from `https://shop.com` read answers from `https://api.other.com`. That rule is called the same-origin policy, and CORS is the way for the server to say "this origin is allowed". The server does it with response headers such as `Access-Control-Allow-Origin`. An origin is the protocol, the host and the port together, so `localhost:3000` and `localhost:8080` are already different.

For many requests, for example with JSON or an `Authorization` header, the browser first asks for permission with an `OPTIONS` request, called a preflight. It carries no cookies and no token, so Spring Security must let the CORS filter answer it before it checks the login. Otherwise the preflight gets a 401 and the real request is never sent, which is the most common problem in projects.

To configure it, I define one `CorsConfigurationSource` bean with the allowed origins, methods and headers, and turn on `http.cors(withDefaults())`. The origins come from the configuration, because they are different in test and production. I do not allow `*`, and together with cookies it is not even possible.

It is also important that CORS does not protect my API. Only browsers follow it, and anybody can call the API with `curl`, so I still need authentication.

## Simple
The browser is a careful guard. Before it gives a page the answer from another site, it asks that site: "Do you know this page?"

## Code
```java
@Bean
CorsConfigurationSource corsConfigurationSource(@Value("${app.cors.origins}") List<String> origins) {
    CorsConfiguration c = new CorsConfiguration();
    c.setAllowedOrigins(origins);
    c.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE"));
    c.setAllowedHeaders(List.of("Authorization", "Content-Type"));
    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/api/**", c);
    return source;
}
```

## Mistakes
- Configuring CORS only in Spring MVC and forgetting Spring Security.
- Allowing every origin to make the error go away.

## Follow-ups
### It works in Postman but not in the browser. Why?
Postman does not check CORS. Only the browser does. So the API works, and the CORS headers are missing.
### What is the difference between CORS and CSRF?
CORS decides which pages may read an answer. CSRF is an attack in which another page sends a request with the user's cookies. CORS does not stop that.
