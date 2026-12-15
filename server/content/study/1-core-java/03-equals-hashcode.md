---
technology: Core Java
topic: equals() and hashCode()
checked: 2026-12-15
---
# What is the contract between equals() and hashCode()?
id: equals-hashcode-contract
subtopic: Contract
difficulty: 1
levels: junior, mid
keywords: equal objects, same hash, reflexive, symmetric, transitive, bucket, consistent, override both
sources: [Object API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Object.html)
check: equal objects must have equal hash codes

## Answer
The contract says that two objects that are equal by `equals()` must have the same `hashCode()`. The reverse is not true, because two different objects may share a hash code, which is simply a collision.

This matters because a `HashMap` first uses the hash code to choose a bucket and only then calls `equals()`. Suppose I write a `CustomerId` class with only `equals()`, add ID 42 to a `HashSet`, and then ask `contains(new CustomerId("42"))`. The answer is false, because the two objects have different default hash codes and the set looks in the wrong bucket.

`equals()` also has its own rules: `a.equals(a)` is true, `a.equals(b)` gives the same answer as `b.equals(a)`, and `a.equals(null)` is false. To stay on the safe side, I use the same fields in both methods and choose fields that do not change.

## Simple
The hash code is the drawer number, and `equals()` compares the contents. Two identical items must go to the same drawer, or you will never find the second one by looking for the first.

## Example
A `CustomerId` class overrides `equals()` only. `set.contains(new CustomerId("42"))` returns false although an equal ID was added, because the default hash code differs for each object.

## Mistakes
- Saying that equal hash codes mean equal objects.
- Using different fields in the two methods. `hashCode()` must only use fields that `equals()` uses.

## Follow-ups
### Is it legal to return a constant from hashCode()?
Yes, it keeps the contract. But every key then lands in one bucket, so lookups become much slower.
### Why does symmetry often break with inheritance?
If `Point.equals` accepts any `Point`, and `ColorPoint.equals` also compares the color, then `point.equals(colorPoint)` can be true while the reverse is false. Comparing `getClass()` or using composition avoids it.

# How do you implement equals() and hashCode() correctly?
id: implement-equals-hashcode
subtopic: Implementation
levels: mid
keywords: record, Objects.hash, getClass, instanceof, fields, null, immutable
sources: [JEP 395: Records](https://openjdk.org/jeps/395) | [Objects API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Objects.html)
check: ensure that two record values are equal if they are of the same type and contain equal component values

## Answer
For a simple value object I use a record, because the compiler writes both methods for me. In a normal class, `equals()` first checks whether it is the same object, then checks the type, and then compares the important fields with `Objects.equals`. `hashCode()` uses exactly the same fields with `Objects.hash`.

I choose fields that cannot change, so that the hash stays the same while the object is in a collection. If I use Lombok, I name the fields myself, since it takes all of them by default.

Two details are easy to miss. The parameter of `equals` must be `Object`, because `equals(Money other)` is a new method that collections never call, and `@Override` catches this mistake. Arrays are the second trap: their `equals` only checks whether it is the same array, so I need `Arrays.equals`. A record that contains an array has the same problem.

## Simple
Decide which fields make two objects "the same". Use exactly those fields in both methods.

## Code
```java
public final class Money {
    private final BigDecimal amount;
    private final String currency;

    Money(BigDecimal amount, String currency) {
        this.amount = amount.stripTrailingZeros();   // 1.0 and 1.00 become equal
        this.currency = currency;
    }

    @Override public boolean equals(Object o) {
        return this == o
            || (o instanceof Money m && amount.equals(m.amount) && currency.equals(m.currency));
    }
    @Override public int hashCode() { return Objects.hash(amount, currency); }
}
```

## Alternatives
- Records: the least code, for plain immutable data.
- Lombok `@EqualsAndHashCode`: short, but it hides which fields are used.

## Mistakes
- Declaring `equals(Money other)`. That is an overload, so collections still use the version from `Object`.
- Comparing arrays with `equals`. Use `Arrays.equals`. A record with an array component has the same problem.

## Follow-ups
### instanceof or getClass()?
For a final class they give the same result, and `instanceof` is shorter. If subclasses may add state, `getClass()` keeps symmetry, but then a subclass or a proxy is never equal to its parent.
### Does Objects.hash have a cost?
Yes, it creates an array for its arguments and boxes primitives. That rarely matters. In a very hot path I would combine the fields by hand with `31 * result + ...`.

# What happens if you change an object that is used as a HashMap key?
id: mutable-map-key
subtopic: Pitfalls
levels: mid, senior
type: scenario
keywords: bucket, lost, wrong bucket, immutable, hash, memory leak, remove, record
sources: [Map API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Map.html)
check: great care must be exercised if mutable objects are used as map keys

## Answer
The entry gets lost. The map chose the bucket from the old hash code, but after the change the key has a new one, so the map searches in a different bucket. `get` returns null and `remove` does nothing, although the entry still appears when I loop over the map.

A realistic case is a session map that uses a `User` object as its key, with the email in the hash code. When a user changes their email, the old entry can never be removed, and the memory slowly grows. If the key is the user ID, nothing goes wrong.

So I use keys that cannot change, such as strings, IDs or records. If a key really must change, I remove the entry first and add it again with the new key. `TreeMap` has the same weakness when I change a field that its comparator uses.

## Simple
You put a letter in the drawer for "A" and then rename it to "B". Later you search drawer "B" and find nothing, although the letter is still in drawer "A".

## Code
```java
Set<List<String>> set = new HashSet<>();
List<String> key = new ArrayList<>(List.of("a"));
set.add(key);
key.add("b");                       // the hash code changes
set.contains(key);                  // false
set.iterator().next() == key;       // true: it is still in there
```

## Example
A session cache uses a `User` object as its key, with the email in `hashCode()`. When a user changes their email, the old entry can never be removed, and memory grows slowly. Using the user ID as the key solves it.

## Mistakes
- Believing the map notices the change and moves the entry.

## Follow-ups
### How would you change a key that is already in a map?
Remove the entry with the old key, then put it back with the new one.
### Does this affect TreeMap as well?
Yes. `TreeMap` finds entries by comparison, so changing a field that the comparator uses breaks the order and the lookups.

# Why can == return true for some Integer values and false for others?
id: integer-cache
subtopic: Identity
levels: junior, mid
keywords: cache, -128, 127, autoboxing, valueOf, reference, identity, unboxing
sources: [Integer API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Integer.html)
check: This method will always cache values in the range -128 to 127

## Answer
With objects, `==` checks whether both variables point to the same object, not whether the values are equal. When Java turns an `int` into an `Integer`, it reuses ready-made objects for the values from -128 to 127. Two variables with 100 therefore point to the same object, while two variables with 1000 usually do not.

This makes for a dangerous bug. Tests often use small numbers and pass, and then the same code fails in production with real IDs. For that reason I always compare `Integer` and `Long` values with `equals()`.

There is a second trap with null. If an `Integer` is null and Java has to turn it into an `int`, as in `if (count == 5)`, I get a `NullPointerException`. When a value can never be missing, I simply use `int` and avoid both problems.

## Simple
Java keeps small numbers ready and shares them. Bigger numbers get a new object each time. `==` asks "is it the same object?", not "is it the same number?".

## Code
```java
Integer a = 100, b = 100;
Integer c = 1000, d = 1000;
a == b;                  // true: the same cached object
c == d;                  // false: two objects
c.equals(d);             // true
c == d.intValue();       // true: one side is primitive, so values are compared
```

## Example
A check such as `order.getStatusCode() == other.getStatusCode()` passes every test that uses small numbers and fails in production with larger ones. This is why static analysis tools warn about it.

## Mistakes
- Relying on the cache as if it were a feature.
- Forgetting that unboxing null throws `NullPointerException`.

## Follow-ups
### Is there a cache for Long and Double?
`Long` caches the same range, -128 to 127. `Double` and `Float` have no such cache.
### Can the range be changed?
In HotSpot, the upper limit for `Integer` can be raised with `-XX:AutoBoxCacheMax`. Code should never depend on it.

# How should a JPA entity implement equals() and hashCode()?
id: jpa-entity-equals
subtopic: Entities
difficulty: 3
levels: mid, senior
keywords: natural key, generated id, proxy, null, constant, business key, persist, set
sources: [Hibernate ORM User Guide: equals() and hashCode()](https://docs.hibernate.org/orm/6.6/userguide/html_single/#mapping-model-pojo-equalshashcode)
check: implementing equals() and hashCode()

## Answer
If the entity has a business key that never changes, such as an ISBN, I use it in both methods. Often there is only an ID that the database creates, and then I must be careful, because that ID is null until the entity is saved.

In that case, `equals()` treats two entities as equal only when both IDs are set and are the same, and `hashCode()` returns a fixed value for the class. Without this, I can create an entity, put it into a `HashSet` and save it, and the set can no longer find it, because the new ID has changed the hash code.

A fixed hash code is slower for very large sets, but loading that many entities is usually the bigger problem. I never include lists or lazy associations, and I do not put Lombok's `@Data` on an entity. It uses every field, so it can load lazy data or even run in an endless loop.

## Simple
A new entity has no ID yet. If the hash code uses the ID, it changes when you save, and a `HashSet` can no longer find the entity.

## Internals
Hibernate may give you a proxy, which is a generated subclass. A strict `getClass()` comparison then says that the entity and its proxy are different. `Hibernate.getClass(o)` or `instanceof` handles this. Fields should be read through getters, because the fields of an uninitialized proxy are empty.

## Code
```java
@Override public boolean equals(Object o) {
    return this == o
        || (o instanceof Book other && id != null && id.equals(other.getId()));
}
@Override public int hashCode() { return Book.class.hashCode(); }
```

## Alternatives
- Assign a UUID in the constructor. The ID then exists from the start, and both methods become simple.
- Keep the default identity methods, if entities never leave one persistence context.

## Mistakes
- Using Lombok `@Data` on an entity. It includes every field, which can load lazy collections or recurse until the stack overflows.

## Follow-ups
### Is a constant hash code slow?
Only in hash collections that hold very many entities of one class. Loading that many entities is usually the bigger problem.
### When does the changing hash actually cause a bug?
When you add a new entity to a `HashSet`, save it so that the ID appears, and then call `contains` or `remove`. The set looks in the wrong bucket.
