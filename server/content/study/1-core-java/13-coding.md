---
technology: Core Java
topic: Coding questions
checked: 2026-12-15
---

# Find the first character in a string that does not repeat.
id: code-first-unique-char
subtopic: Strings
difficulty: 1
levels: junior, mid
type: scenario
keywords: LinkedHashMap, groupingBy, counting, order, O(n), findFirst, optional, two passes
sources: [LinkedHashMap API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/LinkedHashMap.html) | [Collectors API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/Collectors.html)
check: encounter order | counts the number of input elements

## Answer
I go through the string twice. First I count in a map how often each character appears. Then I go through the characters again in their original order and return the first one with count 1. For "swiss" the answer is `w`. This takes O(n) time, and the memory depends only on the number of different characters.

With streams it is the same idea, using `groupingBy` with `counting`. The important detail is the map, because a normal `HashMap` does not keep the order. I therefore pass `LinkedHashMap::new`. If I forget that, the result may look right for short texts and be wrong for others.

Before I write code, I ask whether upper and lower case are the same and whether spaces count. I also say what happens when every character repeats or the text is empty, and return an `Optional` so that the caller must handle it. A solution with `indexOf` and `lastIndexOf` for each character is shorter, but it is O(n²), and I would mention that.

## Simple
Make a tally sheet of all letters. Then read the word again from the start and stop at the first letter with only one mark.

## Code
```java
static Optional<Character> firstUnique(String s) {
    return s.chars().mapToObj(c -> (char) c)
            .collect(Collectors.groupingBy(Function.identity(), LinkedHashMap::new, Collectors.counting()))
            .entrySet().stream()
            .filter(e -> e.getValue() == 1)
            .map(Map.Entry::getKey)
            .findFirst();
}

static char firstUniqueLoop(String s) {          // for plain English letters a-z
    int[] count = new int[26];
    for (char c : s.toCharArray()) count[c - 'a']++;
    for (char c : s.toCharArray()) if (count[c - 'a'] == 1) return c;
    return '_';                                  // nothing found
}
```

## Mistakes
- Using a `HashMap` in the stream version and losing the order.
- Forgetting the case in which every character repeats.

## Follow-ups
### What if the text is a very long stream that you can read only once?
I keep a `LinkedHashSet` of characters seen once and a set of repeated ones. When a character comes again, I move it. The first element of the linked set is the answer.
### Does this work for emoji?
Not with `char`, because an emoji uses two of them. I would use `codePoints()`.

# Find the second highest salary, and the highest paid person in each department.
id: code-second-highest-salary
subtopic: Streams
difficulty: 2
levels: mid, senior
type: scenario
keywords: distinct, sorted, reverseOrder, skip, findFirst, groupingBy, maxBy, collectingAndThen, ties, optional
sources: [Collectors API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/Collectors.html)
check: maxBy | groupingBy

## Answer
For the second highest salary I take the salaries, remove duplicates, sort them from high to low, skip one and take the first. `distinct` is the part that people forget. If two people both earn 9,000, the second highest salary should be the next lower value and not 9,000 again, so I ask the interviewer what they want for ties.

For the best paid person in each department I use `groupingBy` with the department, and `maxBy` inside each group. `maxBy` returns an `Optional`, but a group from `groupingBy` is never empty, so I can safely unwrap it with `collectingAndThen`. Another way, which I find easier to read, is `toMap` with a merge function that keeps the person with the higher salary.

Sorting costs O(n log n). If the list is very long, one loop that remembers the two highest values needs only O(n). And if the data is in a database, I do not load all employees into Java. I let SQL do the work, for example with `DENSE_RANK()`, so that only the result is sent.

## Simple
Write down each different salary once, put them in order from high to low, and read the second line.

## Code
```java
record Employee(String name, String dept, int salary) {}

Optional<Integer> second = employees.stream()
        .map(Employee::salary)
        .distinct()
        .sorted(Comparator.reverseOrder())
        .skip(1)
        .findFirst();

Map<String, Employee> bestPaid = employees.stream()
        .collect(Collectors.toMap(Employee::dept, Function.identity(),
                BinaryOperator.maxBy(Comparator.comparingInt(Employee::salary))));
```

## Mistakes
- Forgetting `distinct()`.
- Calling `get()` on the result when there may be only one salary.

## Follow-ups
### How do you find the second highest salary in each department?
Group by department. In `collectingAndThen`, apply the same steps to each group: distinct, sort, skip one, find first.
### How do you get the average salary per department?
`groupingBy(Employee::dept, averagingInt(Employee::salary))`.

# Find the duplicates in a list, and count how often each word appears.
id: code-duplicates
subtopic: Collections
difficulty: 1
levels: junior, mid
type: scenario
keywords: HashSet, add, returns false, groupingBy, counting, frequency, O(n), merge, filter
sources: [Set API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Set.html) | [HashSet API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/HashSet.html)
check: if it is not already present | constant time performance for the basic operations

## Answer
For duplicates I use a `HashSet`, whose `add` method returns false when the element is already there. I go through the list once, and each time `add` returns false, I have found a duplicate. That is O(n), while comparing every element with every other one is O(n²). With 100,000 elements the difference is huge.

To count words, I use `groupingBy` with `counting`, or a simple loop with `map.merge(word, 1, Integer::sum)`. The counts also give me the duplicates, because those are all the entries with a count above 1. For the three most common words, I sort the entries by count from high to low and take the first three.

I would mention two more things in the interview. For my own classes, this works only if `equals` and `hashCode` are correct. People also often write `.filter(x -> !seen.add(x))` in a stream, which is short and works in a normal stream. The filter changes data outside the stream, however, so it goes wrong in a parallel stream with a normal `HashSet`. I use it only in a simple sequential case, or I write the loop.

## Simple
Put each card on the table. If the same card is already there, you have found a duplicate.

## Code
```java
static <T> Set<T> duplicates(List<T> items) {
    Set<T> seen = new HashSet<>();
    Set<T> twice = new LinkedHashSet<>();
    for (T item : items) if (!seen.add(item)) twice.add(item);
    return twice;
}

Map<String, Long> count = Arrays.stream(text.toLowerCase().split("\\W+"))
        .filter(w -> !w.isBlank())
        .collect(Collectors.groupingBy(Function.identity(), Collectors.counting()));
```

## Mistakes
- Using `list.contains` inside a loop. That is O(n²) again.
- Forgetting that `split` can give an empty first element.

## Follow-ups
### How do you remove duplicates and keep the order?
`new LinkedHashSet<>(list)`, or `stream().distinct()`, which keeps the first one of each.
### What if the data does not fit into memory?
I split it into files by the hash of the key. Equal keys land in the same file, so I can handle one file after the other. Or I let a database do it.

# Find the length of the longest substring without repeating characters.
id: code-longest-unique-substring
subtopic: Strings
difficulty: 2
levels: mid, senior
type: scenario
keywords: sliding window, map, last position, start, max, O(n), two pointers, brute force
sources: [Map API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Map.html)
check: the previous value associated with

## Answer
I use a sliding window, which is a part of the text with no repeated character. I move the right end one character at a time and remember the last position of each character in a map. If the new character is already inside the window, I move the left end to just after its last position. After each step I compare the length of the window with the best one so far.

For "abcabcbb" the window grows to "abc". Then `a` comes again, so the start moves to index 1, and so on, until the answer is 3. The right end visits each character once, so the time is O(n). Checking every possible substring would be O(n³), or O(n²) with a set.

The detail that goes wrong most often is the left end, because it must never move backwards. In "abba", when I reach the last `a`, its old position is 0, but my window already starts at 2. That is why I write `start = Math.max(start, last + 1)`. I show the interviewer this example before I run the code, and I also test an empty text and a text with only one repeated letter.

## Simple
Look at the text through a window. Make it wider on the right. When a letter appears twice, pull the left side in until it is there only once.

## Code
```java
static int longestUnique(String s) {
    Map<Character, Integer> last = new HashMap<>();
    int best = 0, start = 0;
    for (int i = 0; i < s.length(); i++) {
        Integer seen = last.put(s.charAt(i), i);
        if (seen != null) start = Math.max(start, seen + 1);
        best = Math.max(best, i - start + 1);
    }
    return best;
}
```

## Mistakes
- Moving the start without `Math.max`, so that the window grows backwards.
- Starting to write code before explaining the idea.

## Follow-ups
### How do you return the substring itself?
I save the start position whenever I find a new best length, and use `substring` at the end.
### Where else does a sliding window help?
In questions about a connected part of a list or text, such as the largest sum of k numbers in a row, or the shortest part that contains certain letters.

# Write a producer and a consumer that share a limited buffer.
id: code-producer-consumer
subtopic: Concurrency
difficulty: 3
levels: mid, senior
type: scenario
keywords: BlockingQueue, put, take, wait, notifyAll, while, synchronized, full, empty, poison pill, interrupt
sources: [BlockingQueue API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/BlockingQueue.html) | [Object API (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Object.html)
check: producer-consumer | spurious wakeup

## Answer
In real code I use a `BlockingQueue`. The producer calls `put`, which waits while the queue is full, and the consumer calls `take`, which waits while it is empty. The queue does all the locking, so there is little that I can do wrong. The size limit is important, because a producer that is too fast then has to wait instead of filling the memory.

Interviewers often want to see the version with `wait` and `notifyAll`. Both methods are `synchronized` on the same object. `put` waits while the buffer is full, adds the element and wakes the others, and `take` does the opposite. The check must be a `while` loop and not an `if`, because a thread can wake up without a reason, or another thread can take the element first.

I also think about the end, since the consumer has to know when no more work comes. One way is a special last element, called a poison pill, and another is to interrupt the thread. If I catch `InterruptedException`, I do not ignore it. I stop, or I set the interrupt flag again.

## Simple
A baker puts bread on a small shelf, and customers take it. If the shelf is full, the baker waits. If it is empty, the customers wait.

## Code
```java
class Buffer<T> {
    private final Queue<T> items = new ArrayDeque<>();
    private final int limit;
    Buffer(int limit) { this.limit = limit; }

    synchronized void put(T item) throws InterruptedException {
        while (items.size() == limit) wait();
        items.add(item);
        notifyAll();
    }
    synchronized T take() throws InterruptedException {
        while (items.isEmpty()) wait();
        T item = items.remove();
        notifyAll();
        return item;
    }
}
// In a real project: BlockingQueue<Task> queue = new ArrayBlockingQueue<>(100);
```

## Mistakes
- Using `if` in place of `while` around `wait()`.
- Using `notify()`. It can wake a thread of the wrong kind, and then everybody waits.

## Follow-ups
### How do you stop several consumers with a poison pill?
I put one pill for each consumer, or each consumer puts the pill back before it stops.
### Which BlockingQueue do you choose?
`ArrayBlockingQueue` has a fixed limit. `LinkedBlockingQueue` has no real limit unless I give one, so I always pass a size.
