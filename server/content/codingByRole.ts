// Coding problems for the Fresher role (easy) and the AI Engineer role.
import type { CodingProblem } from './coding.js';

const java = (sig: string, ret: string) => `import java.util.*;\n\nclass Solution {\n    public ${sig} {\n        // TODO\n        return ${ret};\n    }\n}\n`;
const py = (sig: string, ret: string) => `class Solution:\n    def ${sig}:\n        # TODO\n        return ${ret}\n`;
const js = (sig: string, ret: string) => `class Solution {\n  ${sig} {\n    // TODO\n    return ${ret};\n  }\n}\n`;

export const ROLE_PROBLEMS: CodingProblem[] = [
  {
    id: 'code-two-sum', title: 'Two numbers that add up', difficulty: 1,
    prompt: 'Given an array of integers nums and an integer target, return the positions of the two numbers that add up to target, smaller position first. Exactly one such pair exists, and you cannot use the same position twice. For example, nums = [2, 7, 11, 15] and target = 9 gives [0, 1]. Implement twoSum. A simple correct solution first is fine; then say how you would make it faster.',
    starter: java('int[] twoSum(int[] nums, int target)', 'new int[0]'),
    harness: `
    Solution s = new Solution();
    run("example", () -> check("example", "[0, 1]", Arrays.toString(s.twoSum(new int[]{2,7,11,15}, 9))));
    run("not the first pair", () -> check("not the first pair", "[1, 2]", Arrays.toString(s.twoSum(new int[]{3,2,4}, 6))));
    run("same value twice", () -> check("same value twice", "[0, 1]", Arrays.toString(s.twoSum(new int[]{3,3}, 6))));
    run("negative numbers", () -> check("negative numbers", "[1, 3]", Arrays.toString(s.twoSum(new int[]{5,-2,9,-6}, -8))));
    run("zero target", () -> check("zero target", "[0, 2]", Arrays.toString(s.twoSum(new int[]{4,1,-4,7}, 0))));
`,
    starters: { python: py('twoSum(self, nums: list[int], target: int) -> list[int]', '[]'), javascript: js('twoSum(nums, target)', '[]') },
    spec: {
      kind: 'fn', method: 'twoSum',
      cases: [
        { name: 'example', args: [[2, 7, 11, 15], 9], expected: [0, 1] },
        { name: 'not the first pair', args: [[3, 2, 4], 6], expected: [1, 2] },
        { name: 'same value twice', args: [[3, 3], 6], expected: [0, 1] },
        { name: 'negative numbers', args: [[5, -2, 9, -6], -8], expected: [1, 3] },
        { name: 'zero target', args: [[4, 1, -4, 7], 0], expected: [0, 2] },
      ],
    },
    pattern: 'Pattern: hash map lookup. For each number you already know the exact partner you need: target minus the number.',
    strategy: 'Strategy: go through the array once with a map from value to position. For each number, check whether target - number is already in the map. If yes, return both positions; if not, store the number and move on.',
    explanation: 'The simple way checks every pair with two loops: O(n²) time, O(1) space. With a hash map, one pass is enough: when you reach the second number of the pair, the first is already stored. Time O(n), space O(n). Check the map before storing the current number, so that the same position is not used twice. Edge cases: equal values, negative numbers.',
  },
  {
    id: 'code-palindrome', title: 'Palindrome check', difficulty: 1,
    prompt: 'Return true if a string reads the same forwards and backwards, looking only at letters and digits and ignoring upper and lower case. For example, "A man, a plan, a canal: Panama" is true and "hello" is false. An empty string is true. Implement isPalindrome.',
    starter: java('boolean isPalindrome(String s)', 'false'),
    harness: `
    Solution s = new Solution();
    Object[][] cases = {{"A man, a plan, a canal: Panama", true}, {"hello", false}, {"", true}, {"No lemon, no melon", true}, {"ab", false}, {"1a2", false}, {".,", true}};
    for (Object[] c : cases) run("\\"" + c[0] + "\\"", () -> check("\\"" + c[0] + "\\"", c[1], s.isPalindrome((String) c[0])));
`,
    starters: { python: py('isPalindrome(self, s: str) -> bool', 'False'), javascript: js('isPalindrome(s)', 'false') },
    spec: {
      kind: 'fn', method: 'isPalindrome',
      cases: ([['A man, a plan, a canal: Panama', true], ['hello', false], ['', true], ['No lemon, no melon', true], ['ab', false], ['1a2', false], ['.,', true]] as [string, boolean][]).map(
        ([t, e]) => ({ name: JSON.stringify(t), args: [t], expected: e }),
      ),
    },
    pattern: 'Pattern: two pointers, one from each end, moving towards the middle.',
    strategy: 'Strategy: start with left = 0 and right = last index. Skip characters that are not letters or digits. Compare the two characters in lower case; if they differ, return false. Move both pointers inwards until they meet.',
    explanation: 'Two pointers compare matching characters from the outside in. Each character is visited at most once, so time is O(n), and no copy is needed, so space is O(1). Cleaning and reversing the string is also correct, with O(n) extra space. Edge cases: empty string, only punctuation, mixed case, digits.',
  },
  {
    id: 'code-brackets', title: 'Valid brackets', difficulty: 1,
    prompt: 'A string contains only the characters ( ) [ ] { }. Return true if every opening bracket is closed by the same type in the correct order. For example, "()[]{}" and "([])" are true; "(]" and "([)]" are false. An empty string is true. Implement isValid.',
    starter: java('boolean isValid(String s)', 'false'),
    harness: `
    Solution s = new Solution();
    Object[][] cases = {{"()[]{}", true}, {"([])", true}, {"(]", false}, {"([)]", false}, {"", true}, {"(", false}, {"]", false}, {"{[()()]}", true}};
    for (Object[] c : cases) run("\\"" + c[0] + "\\"", () -> check("\\"" + c[0] + "\\"", c[1], s.isValid((String) c[0])));
`,
    starters: { python: py('isValid(self, s: str) -> bool', 'False'), javascript: js('isValid(s)', 'false') },
    spec: {
      kind: 'fn', method: 'isValid',
      cases: ([['()[]{}', true], ['([])', true], ['(]', false], ['([)]', false], ['', true], ['(', false], [']', false], ['{[()()]}', true]] as [string, boolean][]).map(
        ([t, e]) => ({ name: JSON.stringify(t), args: [t], expected: e }),
      ),
    },
    pattern: 'Pattern: stack. The last bracket opened must be the first one closed.',
    strategy: 'Strategy: push each opening bracket on a stack. For a closing bracket, the top of the stack must be its matching opening bracket; if the stack is empty or does not match, return false. At the end the stack must be empty.',
    explanation: 'The stack always holds the brackets that are still open, in order. Each character is pushed and popped at most once: time O(n), space O(n). Edge cases: a closing bracket with an empty stack, brackets left open at the end, crossed pairs such as "([)]", and the empty string.',
  },
  {
    id: 'code-first-unique', title: 'First character that does not repeat', difficulty: 1,
    prompt: 'Given a string of lowercase letters, return the position of the first character that appears only once, or -1 if there is none. For example, "leetcode" gives 0 and "loveleetcode" gives 2. Implement firstUnique.',
    starter: java('int firstUnique(String s)', '-1'),
    harness: `
    Solution s = new Solution();
    String[][] cases = {{"leetcode","0"},{"loveleetcode","2"},{"aabb","-1"},{"","-1"},{"z","0"},{"aab","2"}};
    for (String[] c : cases) run("\\"" + c[0] + "\\"", () -> check("\\"" + c[0] + "\\"", c[1], s.firstUnique(c[0])));
`,
    starters: { python: py('firstUnique(self, s: str) -> int', '-1'), javascript: js('firstUnique(s)', '-1') },
    spec: {
      kind: 'fn', method: 'firstUnique',
      cases: ([['leetcode', 0], ['loveleetcode', 2], ['aabb', -1], ['', -1], ['z', 0], ['aab', 2]] as [string, number][]).map(
        ([t, e]) => ({ name: JSON.stringify(t), args: [t], expected: e }),
      ),
    },
    pattern: 'Pattern: count first, then look. You cannot know a character is unique until you have seen the whole string.',
    strategy: 'Strategy: go through the string once and count each character in a map or an array of 26. Go through it again and return the first position whose count is 1.',
    explanation: 'Two passes: the first counts, the second finds the first character with count 1, which keeps the original order. Time O(n). Space O(1), because there are at most 26 different letters. Checking every character against all others also works but takes O(n²). Edge cases: empty string, everything repeats, one character.',
  },
  {
    id: 'code-second-largest', title: 'Second largest number', difficulty: 1,
    prompt: 'Given an array of non-negative integers, return the second largest different value, or -1 if there is none. For example, [4, 9, 2, 9, 7] gives 7, and [5, 5] gives -1. Implement secondLargest, in one pass if you can.',
    starter: java('int secondLargest(int[] nums)', '-1'),
    harness: `
    Solution s = new Solution();
    run("largest appears twice", () -> check("largest appears twice", 7, s.secondLargest(new int[]{4,9,2,9,7})));
    run("all equal", () -> check("all equal", -1, s.secondLargest(new int[]{5,5})));
    run("one number", () -> check("one number", -1, s.secondLargest(new int[]{3})));
    run("empty", () -> check("empty", -1, s.secondLargest(new int[]{})));
    run("zero is a value", () -> check("zero is a value", 0, s.secondLargest(new int[]{0,1})));
    run("descending", () -> check("descending", 8, s.secondLargest(new int[]{10,8,6,1})));
`,
    starters: { python: py('secondLargest(self, nums: list[int]) -> int', '-1'), javascript: js('secondLargest(nums)', '-1') },
    spec: {
      kind: 'fn', method: 'secondLargest',
      cases: [
        { name: 'largest appears twice', args: [[4, 9, 2, 9, 7]], expected: 7 },
        { name: 'all equal', args: [[5, 5]], expected: -1 },
        { name: 'one number', args: [[3]], expected: -1 },
        { name: 'empty', args: [[]], expected: -1 },
        { name: 'zero is a value', args: [[0, 1]], expected: 0 },
        { name: 'descending', args: [[10, 8, 6, 1]], expected: 8 },
      ],
    },
    pattern: 'Pattern: one pass that remembers the best two values so far.',
    strategy: 'Strategy: start largest and second at -1. For each number: if it is greater than largest, the old largest becomes second; otherwise, if it is smaller than largest and greater than second, it becomes second.',
    explanation: 'Keep the two largest different values seen so far. Skipping numbers equal to the largest handles repeats. Time O(n), space O(1). Sorting also works but takes O(n log n), and you must still skip repeats. Edge cases: empty array, one number, all equal, zero as a real value.',
  },
  {
    id: 'code-chunk-words', title: 'Split text into overlapping chunks', difficulty: 2,
    prompt: 'Before indexing a document for retrieval, split its words into chunks. Given a list of words, a chunk size and an overlap (0 <= overlap < size), return the chunks in order. Each chunk starts size - overlap words after the previous one. Stop as soon as a chunk reaches the last word, so no chunk is only a repeat of the end of the previous one. For example, words a b c d e with size 3 and overlap 1 give [[a, b, c], [c, d, e]]. No words give no chunks. Implement chunk.',
    starter: java('List<List<String>> chunk(String[] words, int size, int overlap)', 'new ArrayList<>()'),
    harness: `
    Solution s = new Solution();
    run("example", () -> check("example", "[[a, b, c], [c, d, e]]", s.chunk(new String[]{"a","b","c","d","e"}, 3, 1)));
    run("no overlap, short last chunk", () -> check("no overlap, short last chunk", "[[a, b], [c, d], [e]]", s.chunk(new String[]{"a","b","c","d","e"}, 2, 0)));
    run("shorter than one chunk", () -> check("shorter than one chunk", "[[a, b]]", s.chunk(new String[]{"a","b"}, 5, 2)));
    run("empty", () -> check("empty", "[]", s.chunk(new String[]{}, 4, 1)));
    run("large overlap", () -> check("large overlap", "[[a, b, c], [b, c, d]]", s.chunk(new String[]{"a","b","c","d"}, 3, 2)));
    run("exact fit", () -> check("exact fit", "[[a, b, c]]", s.chunk(new String[]{"a","b","c"}, 3, 1)));
`,
    starters: { python: py('chunk(self, words: list[str], size: int, overlap: int) -> list[list[str]]', '[]'), javascript: js('chunk(words, size, overlap)', '[]') },
    spec: {
      kind: 'fn', method: 'chunk',
      cases: [
        { name: 'example', args: [['a', 'b', 'c', 'd', 'e'], 3, 1], expected: [['a', 'b', 'c'], ['c', 'd', 'e']] },
        { name: 'no overlap, short last chunk', args: [['a', 'b', 'c', 'd', 'e'], 2, 0], expected: [['a', 'b'], ['c', 'd'], ['e']] },
        { name: 'shorter than one chunk', args: [['a', 'b'], 5, 2], expected: [['a', 'b']] },
        { name: 'empty', args: [[], 4, 1], expected: [] },
        { name: 'large overlap', args: [['a', 'b', 'c', 'd'], 3, 2], expected: [['a', 'b', 'c'], ['b', 'c', 'd']] },
        { name: 'exact fit', args: [['a', 'b', 'c'], 3, 1], expected: [['a', 'b', 'c']] },
      ],
    },
    pattern: 'Pattern: fixed-size window that moves by a step of size - overlap.',
    strategy: 'Strategy: start at 0. Take the words from start to min(start + size, length). Add the chunk. If it reached the end, stop; otherwise move start by size - overlap and repeat.',
    explanation: 'The step is size - overlap, which is at least 1, so the loop always ends. Stopping when a chunk reaches the last word avoids a final chunk that only repeats the overlap. Time and space are O(n × size / step), because overlapping words are copied more than once. Edge cases: no words, fewer words than one chunk, an exact fit, a step of 1. In practice you would split on sentences or headings and count tokens.',
  },
  {
    id: 'code-top-similar', title: 'Most similar documents', difficulty: 2,
    prompt: 'You have one query vector and a list of document vectors of the same length. Return the positions of the k documents with the highest cosine similarity to the query, best first. If two are equally similar, the smaller position comes first. Treat similarity with a zero vector as 0. If k is larger than the number of documents, return all of them. Cosine similarity is the dot product divided by the product of the two lengths. Implement topSimilar.',
    starter: java('int[] topSimilar(double[] query, double[][] docs, int k)', 'new int[0]'),
    harness: `
    Solution s = new Solution();
    run("direction, not length", () -> check("direction, not length", "[1, 2]", Arrays.toString(s.topSimilar(new double[]{1,0}, new double[][]{{0,5},{9,0},{1,1}}, 2))));
    run("ties keep order", () -> check("ties keep order", "[0, 1, 2]", Arrays.toString(s.topSimilar(new double[]{1,0}, new double[][]{{2,0},{4,0},{0,1}}, 3))));
    run("zero vector", () -> check("zero vector", "[1, 0, 2]", Arrays.toString(s.topSimilar(new double[]{1,0}, new double[][]{{0,0},{1,2},{-1,0}}, 3))));
    run("k too large", () -> check("k too large", "[0]", Arrays.toString(s.topSimilar(new double[]{1,1}, new double[][]{{3,3}}, 5))));
    run("no documents", () -> check("no documents", "[]", Arrays.toString(s.topSimilar(new double[]{1,1}, new double[][]{}, 2))));
`,
    starters: { python: py('topSimilar(self, query: list[float], docs: list[list[float]], k: int) -> list[int]', '[]'), javascript: js('topSimilar(query, docs, k)', '[]') },
    spec: {
      kind: 'fn', method: 'topSimilar',
      cases: [
        { name: 'direction, not length', args: [[1, 0], [[0, 5], [9, 0], [1, 1]], 2], expected: [1, 2] },
        { name: 'ties keep order', args: [[1, 0], [[2, 0], [4, 0], [0, 1]], 3], expected: [0, 1, 2] },
        { name: 'zero vector', args: [[1, 0], [[0, 0], [1, 2], [-1, 0]], 3], expected: [1, 0, 2] },
        { name: 'k too large', args: [[1, 1], [[3, 3]], 5], expected: [0] },
        { name: 'no documents', args: [[1, 1], [], 2], expected: [] },
      ],
    },
    pattern: 'Pattern: score every document, then take the top k, by sorting or with a heap of size k.',
    strategy: 'Strategy: compute the length of the query once. For each document compute the dot product and its length, and divide, using 0 if either length is 0. Sort positions by score from high to low and then by position, and take the first k.',
    explanation: 'Scoring n documents of d dimensions takes O(n × d). Sorting adds O(n log n); a heap of size k brings that to O(n log k) when k is small. Space is O(n), or O(k) with a heap. If vectors are normalized in advance, the dot product alone is enough. For millions of vectors, an approximate index such as HNSW gives up a little accuracy for much more speed. Edge cases: zero vectors, ties, negative similarity, k larger than n.',
  },
];
