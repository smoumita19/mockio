---
technology: Databases and SQL
topic: SQL and indexes
checked: 2026-12-15
---

# What is a database index, and when does it not help?
id: db-index
subtopic: Indexes
difficulty: 2
levels: mid, senior
keywords: b-tree, sorted, full scan, write cost, selective, function, like, explain, foreign key
sources: [PostgreSQL: Introduction to indexes](https://www.postgresql.org/docs/current/indexes-intro.html)
check: update the index when the table is modified

## Answer
An index is a separate, sorted structure, usually a B-tree. Without it, the database reads the whole table to find my row. With it, the database goes down the tree and finds the row in a few steps, even among millions. An index also helps with sorting, with ranges such as "last 7 days", and with joins.

It is not free, because every insert, every delete and many updates must also change the index, and it needs disk space. I therefore do not put an index on every column, but create one for the queries that really run often.

There are also cases where the database does not use it. If the query returns a big part of the table, reading the whole table is faster, and a column with only a few values, such as `status`, often does not help alone. A function on the column, as in `WHERE lower(email) = ?`, cannot use the normal index on `email` and needs an index on `lower(email)`. `LIKE '%son'` does not work with a normal index either, because the start is unknown, and different data types on both sides can also prevent it.

For this reason I never guess and look at the plan with `EXPLAIN`. One more practical point is that PostgreSQL does not create an index for a foreign key by itself, so joins and deletes can be slow.

## Simple
It is like the index at the end of a book. You do not read every page, you look up the word. But if the word is on every second page, it is faster to read the book.

## Mistakes
- Adding an index for each column "to be safe". Writes get slower, and many are never used.
- Creating an index on a big live table without thinking about locks. In PostgreSQL I use `CREATE INDEX CONCURRENTLY`.

## Follow-ups
### What is the difference between a clustered and a non-clustered index?
In a clustered index, the table itself is stored in the order of the index, so there is only one per table. MySQL's InnoDB does this with the primary key. A non-clustered index is separate and points to the row. Normal PostgreSQL tables have only this kind.
### What is a covering index?
It contains all columns that the query needs, so the database does not have to read the table.

# How do you choose the order of columns in an index with several columns?
id: composite-index
subtopic: Indexes
difficulty: 3
levels: mid, senior
keywords: leftmost, leading column, equality, range, order by, composite, covering, selectivity
sources: [PostgreSQL: Multicolumn indexes](https://www.postgresql.org/docs/current/indexes-multicolumn.html)
check: most efficient when there are constraints on the leading (leftmost) columns

## Answer
The order matters because the index is sorted by the first column, then by the second, and so on. An index on `(customer_id, created_at)` is good for "orders of customer 42" and for "orders of customer 42 in the last month". It is not good for "all orders of the last month", because the dates are sorted only inside each customer.

My rule is to put the columns that I compare with `=` first, and the column for the range or the sorting after them. For `WHERE customer_id = ? AND created_at > ? ORDER BY created_at DESC`, the database jumps to the customer and reads rows that are already in the right order, so it does not need to sort. With the columns the other way round, it would have to read all customers for that time.

An index on `(a, b)` usually makes a separate index on `a` unnecessary, so I can delete that one, but it does not replace an index on `b`. Before I create a new index, I check whether I can extend one that exists. Then I test with `EXPLAIN ANALYZE` on data of a realistic size, because on a small table the database often ignores every index.

## Simple
A phone book is sorted by last name and then by first name. You quickly find "Miller, Anna". But you cannot quickly find everybody named Anna.

## Mistakes
- Putting the date first because it looks important.
- Creating a separate index for each column and expecting the database to combine them as well as one fitting index.

## Follow-ups
### Should the most selective column come first?
Not always. If all columns are compared with `=`, the order matters little for that query. It is more important which other queries can use the same index.
### What is a partial index?
An index for only some rows, such as `WHERE status = 'OPEN'`. It is small and fast when I always look for these rows.

# A query is slow. How do you find the reason and fix it?
id: slow-query
subtopic: Query tuning
difficulty: 3
levels: mid, senior
type: scenario
keywords: EXPLAIN ANALYZE, sequential scan, rows, estimate, index, statistics, n+1, slow query log, limit
sources: [PostgreSQL: Using EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html)
check: EXPLAIN ANALYZE | sequential scan

## Answer
First I make sure that it is really this query. A trace or a list of slow queries, such as `pg_stat_statements`, shows which one costs the most time in total. A query of 20 ms that runs a million times can be worse than one of 5 seconds that runs once a day. Sometimes the query is fast, but the code calls it a hundred times. That is an N+1 problem, and no index will fix it.

Then I run `EXPLAIN ANALYZE` with realistic values and look for three things. If the database reads a whole big table although I need only a few rows, an index is missing or cannot be used. If the estimated number of rows is very different from the real one, the statistics are probably old, and I run `ANALYZE`. Finally, I check which step takes the most time, for example a big sort or a join.

The fixes are usually simple: a fitting index, no function on the column in `WHERE`, only the columns I need, and a limit on the result. Sometimes I rewrite the query, or prepare the numbers for a report in advance. I change one thing at a time and measure again.

I am careful with `EXPLAIN ANALYZE` on an `UPDATE` or `DELETE`, because it really runs the statement. In that case I put it in a transaction and roll back.

## Simple
Ask the database how it looks for the data. If it reads the whole library to find one book, give it a catalogue.

## Mistakes
- Testing on a small table. The plan is different with ten million rows.
- Adding a cache before looking at the query.

## Follow-ups
### The query was fast yesterday and is slow today. What can it be?
The table grew, the statistics are old and the plan changed, other queries hold locks, or different values are used. I compare the plans and look at waiting locks.
### Is SELECT * a problem?
Often a small one. It reads and sends columns that nobody uses, and the database cannot answer from the index alone.

# How do you find the second highest salary in SQL, also for each department?
id: sql-second-highest
subtopic: Queries
difficulty: 2
levels: mid, senior
type: scenario
keywords: DENSE_RANK, ROW_NUMBER, RANK, PARTITION BY, window function, ties, distinct, subquery, max
sources: [PostgreSQL: Window functions tutorial](https://www.postgresql.org/docs/current/tutorial-window.html) | [PostgreSQL: Window functions](https://www.postgresql.org/docs/current/functions-window.html)
check: performs a calculation across a set of table rows | without gaps

## Answer
For the whole table, the short way is to take the highest salary that is lower than the maximum: `SELECT max(salary) FROM employee WHERE salary < (SELECT max(salary) FROM employee)`. It handles two people with the same top salary correctly, and it returns null when there is no second one.

For each department I use a window function, which calculates over a group of rows but keeps every row, while `GROUP BY` would give me only one row per group. `DENSE_RANK() OVER (PARTITION BY department_id ORDER BY salary DESC)` gives each person a rank inside the department, and in the outer query I take rank 2.

The real question here is the difference between the three ranking functions. Say the salaries are 9, 9 and 8. `ROW_NUMBER` gives 1, 2, 3, so the second person with 9 would be "second". `RANK` gives 1, 1, 3, so there is no rank 2 at all. `DENSE_RANK` gives 1, 1, 2, and that is what I want.

Before I write the query, I ask what should happen with equal salaries. The same pattern solves many other tasks, such as finding the latest order of each customer with `ROW_NUMBER`.

## Simple
In a race, two runners share first place. `DENSE_RANK` calls the next one second. `RANK` calls the next one third.

## Code
```sql
SELECT department_id, name, salary
FROM (
    SELECT department_id, name, salary,
           DENSE_RANK() OVER (PARTITION BY department_id ORDER BY salary DESC) AS place
    FROM employee
) ranked
WHERE place = 2;
```

## Mistakes
- Writing `ORDER BY salary DESC LIMIT 1 OFFSET 1` without `DISTINCT`. With two equal top salaries the result is wrong.
- Using the window function directly in `WHERE`. It is calculated later, so I need a subquery.

## Follow-ups
### How do you find duplicate emails?
`SELECT email, count(*) FROM users GROUP BY email HAVING count(*) > 1`.
### What is the difference between WHERE and HAVING?
`WHERE` filters rows before they are grouped. `HAVING` filters the groups afterwards.
