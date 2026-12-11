// Coding problems. The candidate edits Solution.java; Main.java is the
// harness that prints PASS/FAIL lines and a final RESULT line.

export interface CodingProblem {
  id: string;
  title: string;
  prompt: string;
  starter: string;
  harness: string; // body of Main.main
  pattern: string; // hint level 2: names the pattern
  strategy: string; // hint level 3: implementation strategy
  explanation: string; // hint level 4
}

const HELPERS = `
  static int passed = 0, total = 0;
  static void check(String name, Object expected, Object actual) {
    total++;
    String e = String.valueOf(expected), a = String.valueOf(actual);
    if (e.equals(a)) { passed++; System.out.println("PASS " + name); }
    else System.out.println("FAIL " + name + ": expected " + e + " but got " + a);
  }
  static void run(String name, Runnable r) {
    try { r.run(); } catch (Throwable t) { total++; System.out.println("FAIL " + name + ": threw " + t); }
  }
  static String sorted(int[] a) { int[] c = a == null ? new int[0] : a.clone(); java.util.Arrays.sort(c); return java.util.Arrays.toString(c); }
`;

export function harnessSource(p: CodingProblem): string {
  return `import java.util.*;\npublic class Main {\n${HELPERS}\n  public static void main(String[] args) {\n${p.harness}\n    System.out.println("RESULT " + passed + "/" + total);\n  }\n}\n`;
}

export const CODING: CodingProblem[] = [
  {
    id: 'code-longest-substring',
    title: 'Longest substring without repeating characters',
    prompt: 'Given a string s, return the length of the longest substring that contains no repeated characters. For example, "abcabcbb" gives 3 ("abc"). Implement lengthOfLongestSubstring in Solution.java. Start by clarifying the problem out loud, then code, run the tests, and explain your approach and complexity.',
    starter: `import java.util.*;

class Solution {
    public int lengthOfLongestSubstring(String s) {
        // TODO
        return 0;
    }
}
`,
    harness: `
    Solution s = new Solution();
    String[][] cases = {{"abcabcbb","3"},{"bbbbb","1"},{"pwwkew","3"},{"","0"},{" ","1"},{"abba","2"},{"dvdf","3"}};
    for (String[] c : cases) run("\\"" + c[0] + "\\"", () -> check("\\"" + c[0] + "\\"", c[1], s.lengthOfLongestSubstring(c[0])));
`,
    pattern: 'Pattern: sliding window. "Longest contiguous substring with a property" is the constraint that points to it.',
    strategy: 'Strategy: keep a window [left, right]. Move right one step at a time; store the last index of each character in a map. If the character was seen inside the window, jump left to lastIndex + 1. Track the max window length.',
    explanation: 'Sliding window with a last-seen map. Invariant: s[left..right] has no duplicates. Each index enters and leaves the window at most once, so time is O(n); space is O(min(n, alphabet)). Edge cases: empty string, all same characters, "abba" (left must never move backwards — use max(left, last+1)).',
  },
  {
    id: 'code-merge-intervals',
    title: 'Merge overlapping intervals',
    prompt: 'Given an array of intervals [start, end], merge all overlapping intervals and return the merged list sorted by start. For example [[1,3],[2,6],[8,10]] becomes [[1,6],[8,10]]. Touching intervals like [1,4] and [4,5] count as overlapping. Implement merge in Solution.java.',
    starter: `import java.util.*;

class Solution {
    public int[][] merge(int[][] intervals) {
        // TODO
        return new int[0][];
    }
}
`,
    harness: `
    Solution s = new Solution();
    Object[][] cases = {
      {new int[][]{{1,3},{2,6},{8,10},{15,18}}, "[[1, 6], [8, 10], [15, 18]]"},
      {new int[][]{{1,4},{4,5}}, "[[1, 5]]"},
      {new int[][]{{1,4}}, "[[1, 4]]"},
      {new int[][]{{5,7},{1,3}}, "[[1, 3], [5, 7]]"},
      {new int[][]{{1,10},{2,3},{4,5}}, "[[1, 10]]"},
      {new int[][]{}, "[]"},
    };
    for (Object[] c : cases) { String n = Arrays.deepToString((int[][]) c[0]); run(n, () -> check(n, c[1], Arrays.deepToString(s.merge((int[][]) c[0])))); }
`,
    pattern: 'Pattern: sort, then a single linear sweep. Unordered input plus "overlap" suggests sorting by start first.',
    strategy: 'Strategy: sort by start. Keep the last merged interval; for each next interval, if start <= last.end extend last.end = max(last.end, end), otherwise append a new interval.',
    explanation: 'After sorting by start, any interval that overlaps the current merged block must come right after it, so one pass suffices. Time O(n log n) for the sort plus O(n) sweep; space O(n) for output (O(log n) sort stack). Edge cases: empty input, contained intervals ([1,10],[2,3]), touching ends, unsorted input.',
  },
  {
    id: 'code-top-k',
    title: 'Top K frequent elements',
    prompt: 'Given an integer array nums and an integer k, return the k most frequent elements, in any order. You may assume the answer is unique. Implement topKFrequent in Solution.java and aim for better than O(n log n).',
    starter: `import java.util.*;

class Solution {
    public int[] topKFrequent(int[] nums, int k) {
        // TODO
        return new int[0];
    }
}
`,
    harness: `
    Solution s = new Solution();
    run("[1,1,1,2,2,3] k=2", () -> check("[1,1,1,2,2,3] k=2", "[1, 2]", sorted(s.topKFrequent(new int[]{1,1,1,2,2,3}, 2))));
    run("[1] k=1", () -> check("[1] k=1", "[1]", sorted(s.topKFrequent(new int[]{1}, 1))));
    run("negatives", () -> check("negatives", "[-1]", sorted(s.topKFrequent(new int[]{4,4,-1,-1,-1,2}, 1))));
    run("[5,6,5,6,5,7,7,7,7] k=2", () -> check("[5,6,5,6,5,7,7,7,7] k=2", "[5, 7]", sorted(s.topKFrequent(new int[]{5,6,5,6,5,7,7,7,7}, 2))));
    run("k equals distinct", () -> check("k equals distinct", "[1, 2, 3]", sorted(s.topKFrequent(new int[]{3,1,2,1,2,3}, 3))));
`,
    pattern: 'Pattern: hash map counting plus a size-k min-heap (or bucket sort by frequency). "Top k" is the constraint that points to a heap.',
    strategy: 'Strategy: count with a HashMap. Push entries into a PriorityQueue ordered by count ascending; when size exceeds k, poll. The heap ends with the k most frequent.',
    explanation: 'Counting is O(n). A min-heap of size k gives O(n log k) time and O(n) space; bucket sort by frequency gives O(n). Edge cases: k equals number of distinct values, negative numbers, single element.',
  },
  {
    id: 'code-islands',
    title: 'Number of islands',
    prompt: 'Given a 2D grid of \'1\' (land) and \'0\' (water), count the islands. An island is land connected horizontally or vertically. Implement numIslands in Solution.java.',
    starter: `import java.util.*;

class Solution {
    public int numIslands(char[][] grid) {
        // TODO
        return 0;
    }
}
`,
    harness: `
    Solution s = new Solution();
    run("one island", () -> check("one island", 1, s.numIslands(new char[][]{"11110".toCharArray(),"11010".toCharArray(),"11000".toCharArray(),"00000".toCharArray()})));
    run("three islands", () -> check("three islands", 3, s.numIslands(new char[][]{"11000".toCharArray(),"11000".toCharArray(),"00100".toCharArray(),"00011".toCharArray()})));
    run("empty grid", () -> check("empty grid", 0, s.numIslands(new char[][]{})));
    run("all water", () -> check("all water", 0, s.numIslands(new char[][]{"000".toCharArray(),"000".toCharArray()})));
    run("diagonal is separate", () -> check("diagonal is separate", 2, s.numIslands(new char[][]{"10".toCharArray(),"01".toCharArray()})));
`,
    pattern: 'Pattern: graph traversal (DFS or BFS flood fill) over grid cells. "Connected regions" is the constraint that points to it.',
    strategy: 'Strategy: scan every cell. When you find unvisited land, increment the count and flood-fill (DFS/BFS) its 4 neighbours, marking them visited (or flipping them to \'0\').',
    explanation: 'Each cell is visited a constant number of times: O(rows × cols) time. Space is O(rows × cols) worst case for the recursion stack or queue (BFS avoids stack overflow on huge grids). Edge cases: empty grid, all water, diagonal neighbours do not connect.',
  },
  {
    id: 'code-course-schedule',
    title: 'Course schedule (cycle detection)',
    prompt: 'There are numCourses courses labelled 0 to n-1. prerequisites[i] = [a, b] means you must take b before a. Return true if you can finish all courses. Implement canFinish in Solution.java.',
    starter: `import java.util.*;

class Solution {
    public boolean canFinish(int numCourses, int[][] prerequisites) {
        // TODO
        return false;
    }
}
`,
    harness: `
    Solution s = new Solution();
    run("simple chain", () -> check("simple chain", true, s.canFinish(2, new int[][]{{1,0}})));
    run("two-cycle", () -> check("two-cycle", false, s.canFinish(2, new int[][]{{1,0},{0,1}})));
    run("no prerequisites", () -> check("no prerequisites", true, s.canFinish(3, new int[][]{})));
    run("longer cycle", () -> check("longer cycle", false, s.canFinish(4, new int[][]{{1,0},{2,1},{3,2},{1,3}})));
    run("diamond", () -> check("diamond", true, s.canFinish(5, new int[][]{{1,0},{2,0},{3,1},{3,2},{4,3}})));
`,
    pattern: 'Pattern: directed graph cycle detection — topological sort (Kahn\'s algorithm with in-degrees) or DFS with colours.',
    strategy: 'Strategy: build adjacency lists b → a and in-degree counts. Queue all courses with in-degree 0; pop, count it, decrement neighbours, enqueue those reaching 0. You can finish iff the count equals numCourses.',
    explanation: 'A schedule exists iff the graph is acyclic; Kahn\'s algorithm processes every node exactly when no prerequisites remain, so leftover nodes mean a cycle. Time O(V + E), space O(V + E). Edge cases: no edges, self-loop, disconnected components.',
  },
  {
    id: 'code-lru',
    title: 'LRU cache',
    prompt: 'Implement an LRUCache class with a fixed capacity: get(key) returns the value or -1, put(key, value) inserts or updates and, when over capacity, evicts the least recently used key. Both operations should be O(1). Write the LRUCache class in Solution.java.',
    starter: `import java.util.*;

class LRUCache {
    public LRUCache(int capacity) {
        // TODO
    }

    public int get(int key) {
        // TODO
        return -1;
    }

    public void put(int key, int value) {
        // TODO
    }
}
`,
    harness: `
    run("basic sequence", () -> {
      LRUCache c = new LRUCache(2);
      c.put(1, 1); c.put(2, 2);
      check("get 1", 1, c.get(1));
      c.put(3, 3);
      check("2 evicted", -1, c.get(2));
      c.put(4, 4);
      check("1 evicted", -1, c.get(1));
      check("get 3", 3, c.get(3));
      check("get 4", 4, c.get(4));
    });
    run("update refreshes", () -> {
      LRUCache c = new LRUCache(2);
      c.put(1, 1); c.put(2, 2); c.put(1, 10); c.put(3, 3);
      check("updated value kept", 10, c.get(1));
      check("2 evicted after update", -1, c.get(2));
    });
    run("capacity 1", () -> {
      LRUCache c = new LRUCache(1);
      c.put(1, 1); c.put(2, 2);
      check("cap1 evicts", -1, c.get(1));
      check("cap1 keeps newest", 2, c.get(2));
    });
`,
    pattern: 'Pattern: hash map + doubly linked list (Java\'s LinkedHashMap with accessOrder=true does this for you).',
    strategy: 'Strategy: map key → node; keep nodes in a doubly linked list with most-recent at the head. get: move node to head. put: update or insert at head; if size > capacity, remove the tail node and its map entry.',
    explanation: 'The map gives O(1) lookup, the doubly linked list gives O(1) move-to-front and eviction. Space O(capacity). Edge cases: updating an existing key must refresh recency, capacity 1, get on a missing key. In an interview, say whether you would use LinkedHashMap.removeEldestEntry and why you might still hand-roll it.',
  },
  {
    id: 'code-rate-limiter',
    title: 'Per-client sliding-window rate limiter',
    prompt: 'Implement RateLimiter(maxRequests, windowMillis) with allow(clientId, nowMillis). A request is allowed if the client has had fewer than maxRequests allowed requests with timestamp greater than nowMillis - windowMillis. Denied requests do not count. Timestamps per client are non-decreasing. Write the RateLimiter class in Solution.java.',
    starter: `import java.util.*;

class RateLimiter {
    public RateLimiter(int maxRequests, long windowMillis) {
        // TODO
    }

    public boolean allow(String clientId, long nowMillis) {
        // TODO
        return true;
    }
}
`,
    harness: `
    run("window behaviour", () -> {
      RateLimiter r = new RateLimiter(3, 1000);
      check("a@0", true, r.allow("a", 0));
      check("a@100", true, r.allow("a", 100));
      check("a@200", true, r.allow("a", 200));
      check("a@300 denied", false, r.allow("a", 300));
      check("b@300 independent", true, r.allow("b", 300));
      check("a@1000 (0 expired)", true, r.allow("a", 1000));
      check("a@1001 denied", false, r.allow("a", 1001));
      check("a@1100 (100 expired)", true, r.allow("a", 1100));
    });
    run("max 1", () -> {
      RateLimiter r = new RateLimiter(1, 50);
      check("x@0", true, r.allow("x", 0));
      check("x@49 denied", false, r.allow("x", 49));
      check("x@50", true, r.allow("x", 50));
    });
`,
    pattern: 'Pattern: sliding window log — a queue (Deque) of timestamps per client in a HashMap.',
    strategy: 'Strategy: map clientId → ArrayDeque<Long>. On allow: pop timestamps <= now - window from the front; if size < max, add now and return true, else return false.',
    explanation: 'Each timestamp is added and removed at most once, so allow is amortized O(1); space O(clients × maxRequests). Trade-offs to mention: fixed-window counters use less memory but allow bursts at boundaries; across many instances the state must live in something shared like Redis; idle clients need eviction.',
  },
  {
    id: 'code-log-errors',
    title: 'Count server errors per endpoint from logs',
    prompt: 'Each log line looks like "2024-05-01T10:00:00Z GET /api/orders 503 120ms". Implement errorCountsByEndpoint(List<String> lines) returning a map from "METHOD path" to the number of 5xx responses. Skip malformed lines (wrong number of fields or a non-numeric status) instead of failing. Endpoints with no 5xx should not appear.',
    starter: `import java.util.*;

class Solution {
    public Map<String, Integer> errorCountsByEndpoint(List<String> lines) {
        // TODO
        return new HashMap<>();
    }
}
`,
    harness: `
    Solution s = new Solution();
    List<String> logs = Arrays.asList(
      "2024-05-01T10:00:00Z GET /api/orders 503 120ms",
      "2024-05-01T10:00:01Z GET /api/orders 200 20ms",
      "2024-05-01T10:00:02Z POST /api/orders 500 300ms",
      "2024-05-01T10:00:03Z GET /api/orders 502 90ms",
      "garbage line",
      "2024-05-01T10:00:04Z GET /api/users abc 10ms",
      "2024-05-01T10:00:05Z GET /api/users 404 15ms",
      ""
    );
    run("counts 5xx", () -> check("counts 5xx", "{GET /api/orders=2, POST /api/orders=1}", new TreeMap<>(s.errorCountsByEndpoint(logs))));
    run("empty input", () -> check("empty input", "{}", new TreeMap<>(s.errorCountsByEndpoint(new ArrayList<>()))));
    run("only malformed", () -> check("only malformed", "{}", new TreeMap<>(s.errorCountsByEndpoint(Arrays.asList("a b", "x y z 5xx 1ms")))));
`,
    pattern: 'Pattern: straightforward parse-and-aggregate with a HashMap. The real test is defensive parsing.',
    strategy: 'Strategy: for each line, trim and split on whitespace; require exactly 5 fields; parse the status with try/catch; if 500–599, merge("METHOD path", 1, Integer::sum).',
    explanation: 'One pass, O(total characters) time, O(endpoints) space. What interviewers listen for: you clarified the format, handled blank/malformed lines without crashing, used a precise 5xx range check, and would log or count skipped lines in production.',
  },
];

export const CODING_MAP: Record<string, CodingProblem> = Object.fromEntries(CODING.map((p) => [p.id, p]));
