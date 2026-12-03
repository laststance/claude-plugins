# Labelling rubric

Each item is one test file with the one file it tests. The label says what should happen to the **test file as a whole**.

**`purge`**: deleting the file loses nothing, because one of these holds for every test in it:

- It exercises only a single trivial expression (a type check, a null or undefined check, a getter, a constant) that calls no other project code and whose correctness is evident from reading it.
- Its expected value repeats the implementation's own expression, or is a value the test's own mock or stub supplied and that comes back unchanged.

**`keep`**: anything else. In particular, keep a file when any test in it checks:

- an ordering or boundary comparison (`now >= expiresAt` is one expression and still a contract),
- arithmetic, pattern matching or parsing,
- error handling, timing, state, or a call into other project code,
- an expected value written out independently of the implementation.

When unsure, label `keep`. A wrongly kept file costs a little noise; a wrongly deleted file costs a regression nobody sees.

## Status of the seed set

`items.json` holds 7 seed items. Their labels are **provisional**: they were assigned from this rubric when the plugin was written, and the repository owner has not confirmed them. Five items come from [ryota-murakami/utils](https://github.com/ryota-murakami/utils) (MIT); two were written for this benchmark.

Seven items cannot choose a model or a cutoff. The planned set is 210 items labelled by the owner; tracked in the repository's issues.
