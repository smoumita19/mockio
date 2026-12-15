---
technology: Core Java
topic: Collections
checked: 2026-12-15
---
# How do you choose between ArrayList and LinkedList?
id: arraylist-vs-linkedlist
subtopic: Lists
difficulty: 1
levels: junior, mid
type: comparison
keywords: array, constant time, random access, cache, resize, nodes, index
sources: [ArrayList API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/ArrayList.html) | [LinkedList API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/LinkedList.html)
check: The constant factor is low compared to that for the LinkedList implementation | Doubly-linked list implementation

## Answer
I use `ArrayList` by default. It keeps its elements in an array, so reading by index is O(1) and adding at the end is O(1) on average. Looping is fast too, because the references sit next to each other in memory.

`LinkedList` creates a separate node for each element and has to walk through the list to reach an index. People often say that it is faster for inserting in the middle, but that is only half true. Changing the links is quick, while walking to the right place is O(n). `ArrayList` has to move the elements after that place, which is also O(n), but it does so in one fast memory copy and usually wins.

So `LinkedList` only helps when I add and remove at the ends, and even then `ArrayDeque` is usually better. If I know the size in advance, for example 10,000 rows, I pass it to the `ArrayList` constructor so that the array does not have to grow many times.

## Simple
An `ArrayList` is a row of numbered seats: you can go straight to seat 50. A `LinkedList` is a treasure hunt: each clue only tells you where the next one is.

## Internals
When an `ArrayList` is full, it allocates a larger array and copies the references across. A single `add` can therefore cost O(n), but spread over many calls the cost is constant. Inserting in the middle shifts everything after it, which is O(n), but it is one fast block copy.

A `LinkedList` insert is O(1) only once you are at the right node. Reaching that node by index is O(n), so `list.add(index, x)` is O(n) in both classes.

## Example
A service loads 10,000 rows and returns them as JSON. With `ArrayList`, passing the expected size to the constructor avoids repeated copying. With `LinkedList`, a loop that calls `get(i)` becomes O(n²).

## Alternatives
- `ArrayDeque` for a queue or a stack.
- `List.of(...)` for a small list that never changes.
- `CopyOnWriteArrayList` for many concurrent readers and very few writes.

## Mistakes
- Saying that `LinkedList` inserts in the middle in O(1) without mentioning the walk to get there.
- Choosing `LinkedList` for "many inserts" without measuring.

## Follow-ups
### What does amortized constant time mean?
One `add` may be slow because the array has to grow, but growth happens rarely enough that n adds cost O(n) in total. On average each add is constant.
### How would you remove elements while iterating?
I would call `removeIf` with a condition, or use the iterator's own `remove`. Removing through the list inside a for-each loop usually throws `ConcurrentModificationException`.

# How does HashMap work internally?
id: hashmap-internals
subtopic: HashMap
difficulty: 2
levels: mid, senior
keywords: bucket, hash, equals, collision, linked list, tree, resize, load factor
sources: [HashMap API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/HashMap.html) | [JEP 180: Handle Frequent HashMap Collisions with Balanced Trees](https://openjdk.org/jeps/180) | [HashMap source (OpenJDK 21)](https://github.com/openjdk/jdk21u/blob/master/src/java.base/share/classes/java/util/HashMap.java)
check: the default load factor (.75) offers a good tradeoff between time and space costs | balanced trees rather than linked lists

## Answer
`HashMap` keeps its entries in an array of buckets. It uses the key's `hashCode()` to choose the bucket, and then `equals()` to find the exact key inside it. On average a lookup is therefore O(1).

When two keys land in the same bucket, we call it a collision, and the entries form a linked list. If that list reaches 8 entries and the table has at least 64 buckets, it becomes a red-black tree, so a search in a crowded bucket takes about O(log n) instead of O(n). When the map is 75% full, the array doubles in size. With the default capacity of 16, this first happens when the 13th entry is added.

Two things matter in daily work. Keys should be immutable, because a key that changes after the insert can no longer be found. And `HashMap` is not thread-safe, so entries can get lost when two threads write at once. In that case I use `ConcurrentHashMap`.

## Simple
Picture a cupboard with numbered drawers. The key tells you which drawer to open, so you never search the whole cupboard. If a drawer holds several items, you check their labels one by one.

## Internals
1. The spread hash is `h ^ (h >>> 16)`. It mixes the high bits into the low bits, because only the low bits choose the bucket.
2. The bucket index is `(n - 1) & hash`. This works because the table length `n` is always a power of two.
3. A bucket becomes a tree when it reaches 8 entries and the table has at least 64 buckets. With a smaller table, the map resizes instead. A tree turns back into a list when a resize leaves it with 6 entries or fewer.
4. On a resize, each entry either stays at its index or moves up by exactly the old capacity, so hashes are not computed again.

The numbers 8, 64 and 6 are OpenJDK implementation details, not part of the API.

## Example
A cache holds 100,000 products by ID. `new HashMap<>(100_000)` still resizes once: the capacity is rounded up to 131,072, and the map grows at 75% of that, which is 98,304 entries. `HashMap.newHashMap(100_000)`, added in Java 19, picks the right size.

## Code
```java
Map<String, Integer> stock = HashMap.newHashMap(100_000); // Java 19+
stock.merge("sku-1", 5, Integer::sum);   // insert or add
int left = stock.getOrDefault("sku-2", 0);
```

## Alternatives
- `LinkedHashMap` keeps insertion or access order, at the cost of extra links per entry.
- `TreeMap` keeps keys sorted, with O(log n) operations.
- `ConcurrentHashMap` is the choice when threads share the map.
- `EnumMap` is smaller and faster when the keys are an enum.

## Mistakes
- Saying the key's `hashCode()` is the bucket index. It is mixed and masked first.
- Saying lookups are always O(1). That depends on a good spread of hashes.
- Using a mutable object as a key and changing it after the insert.

## Follow-ups
### How are collisions handled?
Entries with the same bucket index are kept in that bucket as a linked list, and `equals()` picks out the right one. When the list grows long in a large enough table, it becomes a red-black tree, so the worst case improves from O(n) to O(log n).
### When does HashMap resize?
When the number of entries exceeds capacity × load factor. With the defaults, 16 and 0.75, the first resize happens when the 13th entry is added.
### Why is HashMap not thread-safe?
Its updates are not synchronized. Two threads writing at once can lose entries, and a reader can see a half-finished resize. I would use `ConcurrentHashMap` instead.
### Can a key be null?
Yes. `HashMap` allows one null key, stored in bucket 0, and any number of null values. `ConcurrentHashMap` allows neither.

# HashMap, Hashtable or ConcurrentHashMap: which do you use and why?
id: hashmap-vs-concurrenthashmap
subtopic: Concurrent collections
difficulty: 2
levels: mid, senior
type: comparison
keywords: thread-safe, lock, synchronized, null, atomic, compute, merge, bucket
sources: [ConcurrentHashMap API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html) | [Hashtable API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Hashtable.html)
check: retrieval operations do not entail locking | it is recommended to use ConcurrentHashMap in place of Hashtable

## Answer
I use `HashMap` when only one thread uses the map and `ConcurrentHashMap` when several threads share it. `Hashtable` is an old class that I no longer use, because it locks the whole map on every call and makes all threads wait for each other.

`ConcurrentHashMap` scales much better, since reads need no lock and a write locks only a single bucket. Another difference is that it does not allow null. If it did, a null result could mean either "missing" or "stored as null", and I could not tell which.

The typical mistake is to think that it makes all my code safe. Only each single call is atomic, so `map.put(id, map.get(id) + 1)` still loses updates when another thread writes between the two calls. `map.merge(id, 1, Integer::sum)` does the whole step at once, and `computeIfAbsent` does the same for creating a missing value.

## Simple
`Hashtable` is a shop with one door and one key. `ConcurrentHashMap` locks only the shelf you are changing, so everybody else keeps shopping. `HashMap` has no locks, so it is for one person.

## Internals
Since Java 8, an insert into an empty bucket uses a compare-and-set with no lock. An insert into an occupied bucket synchronizes on the first node of that bucket. Threads that find the table being resized help to move buckets. The older design with 16 segments was used up to Java 7.

Iterators are weakly consistent: they never throw `ConcurrentModificationException`, and they may or may not show changes made after they were created.

## Example
Counting requests per customer with `map.put(id, map.get(id) + 1)` loses updates even on a `ConcurrentHashMap`, because another thread can write between the read and the write. `merge` does both in one atomic step.

## Code
```java
ConcurrentMap<String, LongAdder> hits = new ConcurrentHashMap<>();
hits.computeIfAbsent(customerId, k -> new LongAdder()).increment();
```

## Alternatives
- `Collections.synchronizedMap` uses one lock for everything. It suits low contention or code that needs to lock across several calls.
- A cache library such as Caffeine, when entries should also expire or be evicted.

## Mistakes
- Believing that a sequence of calls on a `ConcurrentHashMap` is atomic. Only each single call is.
- Doing slow work, such as a remote call, inside `computeIfAbsent`. Other updates to the same bucket wait for it.
- Relying on an exact `size()` while other threads are writing.

## Follow-ups
### Why does ConcurrentHashMap reject null?
With null allowed, `get` returning null could mean "missing" or "mapped to null". In a single thread you can check with `containsKey`, but with concurrent writers the answer could change between the two calls.
### What happens if computeIfAbsent updates the same map inside its function?
That is not allowed. It can throw `IllegalStateException` for a recursive update, or in older versions hang.

# What is the difference between fail-fast and weakly consistent iterators?
id: fail-fast-iterators
subtopic: Iteration
difficulty: 2
levels: mid
type: comparison
keywords: ConcurrentModificationException, modCount, best effort, weakly consistent, snapshot, removeIf
sources: [ConcurrentModificationException API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/ConcurrentModificationException.html) | [java.util.concurrent package](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/package-summary.html)
check: Fail-fast operations throw ConcurrentModificationException on a best-effort basis | they may proceed concurrently with other operations

## Answer
A fail-fast iterator throws `ConcurrentModificationException` when the collection is changed during the loop. The iterators of `ArrayList` and `HashMap` work this way. A weakly consistent iterator, such as the one from `ConcurrentHashMap`, keeps going and may or may not show the new changes.

Inside, `ArrayList` counts its changes in a field called `modCount`, and the iterator compares that number on each step. Java does not guarantee that it always notices a change, so this is only a help for finding bugs. Many websites call the other kind "fail-safe" and say that it works on a copy. That is true for `CopyOnWriteArrayList`, but not for `ConcurrentHashMap`, which reads the live map.

The exception does not need two threads. The most common cause is one thread that calls `list.remove(x)` inside a for-each loop. I fix it with `removeIf` or the iterator's own `remove` method, and I never catch the exception, because it points to a bug.

## Simple
Fail-fast: "somebody changed the list while I was reading, so I stop". Weakly consistent: "somebody changed it, I carry on, and I may or may not see the change".

## Internals
`ArrayList` and `HashMap` keep a counter, `modCount`, that goes up on each structural change. The iterator remembers the value it started with and compares it on each `next()`. The counter is not synchronized, which is one reason why detection is only best effort.

## Example
A nightly job loops over a list of orders and calls `orders.remove(order)` for the cancelled ones. It fails with one thread, because the list changed behind the iterator's back. `orders.removeIf(Order::isCancelled)` fixes it.

## Mistakes
- Thinking the exception needs two threads. One thread is enough.
- Catching the exception and carrying on. It signals a bug.
- Saying that every "fail-safe" iterator works on a copy. `CopyOnWriteArrayList` does. `ConcurrentHashMap` reads the live map.

## Follow-ups
### Does removing an element always throw?
No. If you remove the second-to-last element of an `ArrayList` in a for-each loop, `hasNext()` returns false and the loop ends early without an exception. That hides the bug.
### When would you choose CopyOnWriteArrayList?
When reads vastly outnumber writes, as with a list of listeners. Every write copies the whole array, so frequent writes are expensive.

# When would you use Comparable and when Comparator?
id: comparable-vs-comparator
subtopic: Sorting
difficulty: 1
levels: junior, mid
type: comparison
keywords: natural order, compareTo, compare, thenComparing, consistent with equals, treeset
sources: [Comparable API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Comparable.html) | [Comparator API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Comparator.html)
check: This ordering is referred to as the class's natural ordering | strongly recommended

## Answer
`Comparable` gives a class one natural order, which is written inside the class in the `compareTo` method. `Comparator` is a separate object, so I can have many different orders and can also sort classes that I did not write.

I use `Comparable` when the order is obvious, as it is for dates or version numbers. For business sorting, such as first by priority and then by date, I build a comparator with `Comparator.comparing` and `thenComparing`, because that reads almost like the requirement.

There are two bugs that I look for in reviews. The first is `return a.x - b.x`, which overflows with very large numbers, so I use `Integer.compare`. The second concerns `TreeSet` and `TreeMap`, which use the comparison and not `equals()`. If my comparator returns 0 for two different orders with the same date, the set keeps only one of them, so I add a unique last field such as the ID.

## Simple
`Comparable`: the object itself knows how to compare with another one. `Comparator`: a referee outside compares two objects, and you can have a different referee for each order.

## Example
An order list can be sorted by date on one screen and by amount on another. Neither is "the" natural order, so two comparators are clearer than one `compareTo`.

## Code
```java
Comparator<Order> byUrgency = Comparator
    .comparing(Order::priority, Comparator.reverseOrder())
    .thenComparing(Order::createdAt)
    .thenComparing(Order::id);          // a stable tie-break
orders.sort(byUrgency);
```

## Mistakes
- Writing `a.x - b.x`. It overflows for large values. `Integer.compare` is safe.
- Letting `compareTo` return 0 for objects that are not equal, then putting them in a `TreeSet`. The second one is silently dropped.

## Follow-ups
### What does "consistent with equals" mean?
That `compareTo` returns 0 exactly when `equals` returns true. `BigDecimal` breaks this: 1.0 and 1.00 compare as 0 but are not equal, so a `HashSet` keeps both and a `TreeSet` keeps one.
### How do you sort values that may be null?
Wrap the comparator in `Comparator.nullsFirst` or `nullsLast`.

# How would you build an LRU cache in Java?
id: lru-cache
subtopic: Maps
difficulty: 3
levels: mid, senior
type: scenario
keywords: linkedhashmap, access order, removeEldestEntry, doubly linked list, evict, thread, caffeine
sources: [LinkedHashMap API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/LinkedHashMap.html)
check: This kind of map is well-suited to building LRU caches

## Answer
An LRU cache has a fixed size, and when it is full, it removes the entry that was not used for the longest time. The simplest way to build one is a `LinkedHashMap` in access order: I pass `true` as the third constructor argument and override `removeEldestEntry`.

If I have to build it by hand, I combine a hash map with a doubly linked list. The map finds an entry in O(1), and the list keeps the order of use, so moving an entry to the front or removing the last one is O(1) too.

The trap is thread safety. In access order even `get` changes the order of the list, so it needs a lock just as `put` does. I also remember that LRU limits the size of the cache but not the age of the data, so I usually need an expiry time as well. In production I would therefore use Caffeine, or Redis if several instances must share the same cache.

## Simple
Imagine a small desk. Each time you use a book, you put it on top of the pile. When the desk is full, you remove the book at the bottom.

## Internals
In access order, every `get` moves the entry to the end of the linked list, so the first entry is always the least recently used. This means that even `get` changes the structure, so read-only access from several threads is unsafe without a lock.

## Code
```java
class LruCache<K, V> extends LinkedHashMap<K, V> {
    private final int max;

    LruCache(int max) {
        super(16, 0.75f, true);   // true = order by access
        this.max = max;
    }

    @Override
    protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
        return size() > max;
    }
}
```

## Alternatives
- Caffeine: concurrent, with size and time limits and a better eviction policy than plain LRU.
- Redis: shared between instances, at the cost of a network call and serialization.

## Mistakes
- Protecting only `put` with a lock. `get` modifies the order too.
- Forgetting expiry. An LRU limit controls memory, not how stale the data is.

## Follow-ups
### How would you make it thread-safe?
For low traffic, I would wrap it with `Collections.synchronizedMap`. One lock limits throughput, so under load I would move to Caffeine instead of writing my own lock striping.
### When is LRU a poor policy?
When a job scans many items once. The scan pushes out the items that are used often. Policies that also count frequency handle this better.
