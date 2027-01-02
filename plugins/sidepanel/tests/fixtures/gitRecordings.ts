// Written by recordGit.mjs; run it again instead of editing this

/** What Git and the disk answered: runs as `folder> command` with exit code, output and error output. */
export type Recording = {
  runs: Record<string, [exitCode: number, stdout: string, stderr: string]>
  folders: Record<string, { name: string; kind: string; size: number; mtimeMs: number; isLink: boolean }[]>
  files: Record<string, string>
  /** Repositories inside the recorded one, as a turn's record looks them up. */
  stats?: Record<string, { kind: string; size: number; mtimeMs: number; isLink: boolean }>
}

export const RECORDINGS = {
  "many kinds": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "feature\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "b7fcefc\n",
        ""
      ],
      "/repo> git for-each-ref --format=%(refname) %(symref) refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/main refs/heads/master": [
        0,
        "refs/heads/main \nrefs/remotes/origin/HEAD refs/remotes/origin/main\nrefs/remotes/origin/main \n",
        ""
      ],
      "/repo> git merge-base HEAD refs/remotes/origin/HEAD": [
        0,
        "7db4952690f0e6f77f63fe597109949fd5884327\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 7db4952690f0e6f77f63fe597109949fd5884327 --": [
        0,
        ":100644 100644 1275430 0000000 M\u0000:a \"b\"\t\\\u0001.txt\u0000:100644 100644 f522bd4 0000000 M\u0000app/[id]/page.tsx\u0000:100644 100644 3d93859 0000000 M\u0000app/i/page.tsx\u0000:100644 120000 814f4a4 0000000 T\u0000becomes-link.txt\u0000:100644 100644 a1a53b5 0000000 M\u0000blank.txt\u0000:000000 100644 0000000 d0fe822 A\u0000committed.ts\u0000:100644 100644 8d44343 0000000 M\u0000dashes.sql\u0000:100644 000000 286c5f5 0000000 D\u0000deleted.txt\u0000:100644 100644 24769dc 0000000 M\u0000docs/仕様 書.md\u0000:100644 100644 d348a97 71658b2 R095\u0000edited-before.txt\u0000edited.txt\u0000:100644 100644 20b5be9 0000000 M\u0000image.png\u0000:160000 160000 42e79d1 0000000 M\u0000library\u0000:100644 100644 4e349b5 0000000 M\u0000line-ends.txt\u0000:100644 100755 1a24852 0000000 M\u0000mode.sh\u0000:100644 100644 bce351e 0000000 M\u0000no-newline.txt\u0000:100644 100644 0ff3bbb 0ff3bbb R100\u0000renamed-before.txt\u0000renamed.txt\u0000:100644 100644 4e98031 0000000 M\u0000src/app.ts\u0000:000000 100644 0000000 19d9cc8 A\u0000staged.ts\u0000:100644 100644 1c99002 0000000 M\u0000two-places.txt\u0000:100644 100644 e1587ff 0000000 M\u0000windows.txt\u00001\t0\t:a \"b\"\t\\\u0001.txt\u00001\t0\tapp/[id]/page.tsx\u00001\t0\tapp/i/page.tsx\u00001\t2\tbecomes-link.txt\u00001\t1\tblank.txt\u00001\t0\tcommitted.ts\u00000\t1\tdashes.sql\u00000\t1\tdeleted.txt\u00001\t0\tdocs/仕様 書.md\u00001\t1\t\u0000edited-before.txt\u0000edited.txt\u0000-\t-\timage.png\u00001\t1\tlibrary\u00001\t1\tline-ends.txt\u00000\t0\tmode.sh\u00001\t1\tno-newline.txt\u00000\t0\t\u0000renamed-before.txt\u0000renamed.txt\u00001\t1\tsrc/app.ts\u00001\t0\tstaged.ts\u00002\t2\ttwo-places.txt\u00001\t1\twindows.txt\u0000",
        ""
      ],
      "/repo> git ls-files --unmerged -z": [
        0,
        "",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "docs/が.md\u0000empty.ts\u0000nested/\u0000new.png\u0000new.ts\u0000outside\u0000say \"hi\"\tnow\\.txt\u0000日本 語.md\u0000",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --untracked --count -z -I -e  -- docs/が.md new.png new.ts say \"hi\"\tnow\\.txt 日本 語.md": [
        0,
        "docs/が.md\u00001\nnew.ts\u00002\nsay \"hi\"\tnow\\.txt\u00001\n日本 語.md\u00001\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 7db4952690f0e6f77f63fe597109949fd5884327 -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt committed.ts dashes.sql docs/仕様 書.md edited-before.txt edited.txt library line-ends.txt no-newline.txt src/app.ts staged.ts two-places.txt windows.txt": [
        0,
        "diff --git \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\" \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\nindex 1275430..a67a12a 100644\n--- \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n+++ \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n@@ -1 +1,2 @@\n same\n+more\ndiff --git a/app/[id]/page.tsx b/app/[id]/page.tsx\nindex f522bd4..604a2c6 100644\n--- a/app/[id]/page.tsx\n+++ b/app/[id]/page.tsx\n@@ -1 +1,2 @@\n page\n+more\ndiff --git a/app/i/page.tsx b/app/i/page.tsx\nindex 3d93859..ea19cd9 100644\n--- a/app/i/page.tsx\n+++ b/app/i/page.tsx\n@@ -1 +1,2 @@\n other page\n+more\ndiff --git a/becomes-link.txt b/becomes-link.txt\ndeleted file mode 100644\nindex 814f4a4..0000000\n--- a/becomes-link.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\ndiff --git a/becomes-link.txt b/becomes-link.txt\nnew file mode 120000\nindex 0000000..33b030c\n--- /dev/null\n+++ b/becomes-link.txt\n@@ -0,0 +1 @@\n+mode.sh\n\\ No newline at end of file\ndiff --git a/blank.txt b/blank.txt\nindex a1a53b5..bc8fe6d 100644\n--- a/blank.txt\n+++ b/blank.txt\n@@ -1,3 +1,3 @@\n a\n \n-b\n+c\ndiff --git a/committed.ts b/committed.ts\nnew file mode 100644\nindex 0000000..d0fe822\n--- /dev/null\n+++ b/committed.ts\n@@ -0,0 +1 @@\n+committed\ndiff --git a/dashes.sql b/dashes.sql\nindex 8d44343..82198ea 100644\n--- a/dashes.sql\n+++ b/dashes.sql\n@@ -1,2 +1 @@\n--- a comment\n select 1\ndiff --git a/docs/仕様 書.md b/docs/仕様 書.md\nindex 24769dc..9baf4bf 100644\n--- a/docs/仕様 書.md\t\n+++ b/docs/仕様 書.md\t\n@@ -1 +1,2 @@\n は\n+が\ndiff --git a/edited-before.txt b/edited.txt\nsimilarity index 95%\nrename from edited-before.txt\nrename to edited.txt\nindex d348a97..71658b2 100644\n--- a/edited-before.txt\n+++ b/edited.txt\n@@ -7,7 +7,7 @@\n 107\n 108\n 109\n-110\n+ten\n 111\n 112\n 113\ndiff --git a/library b/library\nindex 42e79d1..48e6496 160000\n--- a/library\n+++ b/library\n@@ -1 +1 @@\n-Subproject commit 42e79d167db2fa0dc45ae120637b3cbc717ab926\n+Subproject commit 48e649613fc8364fc1ef88c6d310178de7a5ef74\ndiff --git a/line-ends.txt b/line-ends.txt\nindex 4e349b5..73b5496 100644\n--- a/line-ends.txt\n+++ b/line-ends.txt\n@@ -1,2 +1,2 @@\n-one\r\n+one\n two\r\ndiff --git a/no-newline.txt b/no-newline.txt\nindex bce351e..5fd7405 100644\n--- a/no-newline.txt\n+++ b/no-newline.txt\n@@ -1,2 +1,2 @@\n same\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\ndiff --git a/src/app.ts b/src/app.ts\nindex 4e98031..e6ce98c 100644\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -18,7 +18,7 @@ function main() {\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\ndiff --git a/staged.ts b/staged.ts\nnew file mode 100644\nindex 0000000..19d9cc8\n--- /dev/null\n+++ b/staged.ts\n@@ -0,0 +1 @@\n+staged\ndiff --git a/two-places.txt b/two-places.txt\nindex 1c99002..515da32 100644\n--- a/two-places.txt\n+++ b/two-places.txt\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n@@ -32,7 +32,7 @@\n 32\n 33\n 34\n-35\n+thirty-five\n 36\n 37\n 38\ndiff --git a/windows.txt b/windows.txt\nindex e1587ff..d48bcb7 100644\n--- a/windows.txt\n+++ b/windows.txt\n@@ -1,3 +1,3 @@\n one\r\n-two\r\n+2\r\n three\r\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt committed.ts dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts staged.ts two-places.txt windows.txt": [
        0,
        ":a \"b\"\t\\\u0001.txt\u00002\napp/[id]/page.tsx\u00002\napp/i/page.tsx\u00002\nblank.txt\u00003\ncommitted.ts\u00001\ndashes.sql\u00001\ndocs/仕様 書.md\u00002\nedited.txt\u000020\nline-ends.txt\u00002\nno-newline.txt\u00002\nsrc/app.ts\u000032\nstaged.ts\u00001\ntwo-places.txt\u000040\nwindows.txt\u00003\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":100644 100644 1275430 0000000 M\u0000:a \"b\"\t\\\u0001.txt\u0000:100644 100644 f522bd4 0000000 M\u0000app/[id]/page.tsx\u0000:100644 100644 3d93859 0000000 M\u0000app/i/page.tsx\u0000:100644 120000 814f4a4 0000000 T\u0000becomes-link.txt\u0000:100644 100644 a1a53b5 0000000 M\u0000blank.txt\u0000:100644 100644 8d44343 0000000 M\u0000dashes.sql\u0000:100644 000000 286c5f5 0000000 D\u0000deleted.txt\u0000:100644 100644 24769dc 0000000 M\u0000docs/仕様 書.md\u0000:100644 100644 d348a97 0000000 M\u0000edited.txt\u0000:100644 100644 20b5be9 0000000 M\u0000image.png\u0000:160000 160000 42e79d1 0000000 M\u0000library\u0000:100644 100644 4e349b5 0000000 M\u0000line-ends.txt\u0000:100644 100755 1a24852 0000000 M\u0000mode.sh\u0000:100644 100644 bce351e 0000000 M\u0000no-newline.txt\u0000:100644 100644 4e98031 0000000 M\u0000src/app.ts\u0000:100644 100644 1c99002 0000000 M\u0000two-places.txt\u0000:100644 100644 e1587ff 0000000 M\u0000windows.txt\u00001\t0\t:a \"b\"\t\\\u0001.txt\u00001\t0\tapp/[id]/page.tsx\u00001\t0\tapp/i/page.tsx\u00001\t2\tbecomes-link.txt\u00001\t1\tblank.txt\u00000\t1\tdashes.sql\u00000\t1\tdeleted.txt\u00001\t0\tdocs/仕様 書.md\u00001\t1\tedited.txt\u0000-\t-\timage.png\u00001\t1\tlibrary\u00001\t1\tline-ends.txt\u00000\t0\tmode.sh\u00001\t1\tno-newline.txt\u00001\t1\tsrc/app.ts\u00002\t2\ttwo-places.txt\u00001\t1\twindows.txt\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --ours -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts two-places.txt windows.txt": [
        0,
        "diff --git \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\" \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\nindex 1275430..a67a12a 100644\n--- \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n+++ \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n@@ -1 +1,2 @@\n same\n+more\ndiff --git a/app/[id]/page.tsx b/app/[id]/page.tsx\nindex f522bd4..604a2c6 100644\n--- a/app/[id]/page.tsx\n+++ b/app/[id]/page.tsx\n@@ -1 +1,2 @@\n page\n+more\ndiff --git a/app/i/page.tsx b/app/i/page.tsx\nindex 3d93859..ea19cd9 100644\n--- a/app/i/page.tsx\n+++ b/app/i/page.tsx\n@@ -1 +1,2 @@\n other page\n+more\ndiff --git a/becomes-link.txt b/becomes-link.txt\ndeleted file mode 100644\nindex 814f4a4..0000000\n--- a/becomes-link.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\ndiff --git a/becomes-link.txt b/becomes-link.txt\nnew file mode 120000\nindex 0000000..33b030c\n--- /dev/null\n+++ b/becomes-link.txt\n@@ -0,0 +1 @@\n+mode.sh\n\\ No newline at end of file\ndiff --git a/blank.txt b/blank.txt\nindex a1a53b5..bc8fe6d 100644\n--- a/blank.txt\n+++ b/blank.txt\n@@ -1,3 +1,3 @@\n a\n \n-b\n+c\ndiff --git a/dashes.sql b/dashes.sql\nindex 8d44343..82198ea 100644\n--- a/dashes.sql\n+++ b/dashes.sql\n@@ -1,2 +1 @@\n--- a comment\n select 1\ndiff --git a/docs/仕様 書.md b/docs/仕様 書.md\nindex 24769dc..9baf4bf 100644\n--- a/docs/仕様 書.md\t\n+++ b/docs/仕様 書.md\t\n@@ -1 +1,2 @@\n は\n+が\ndiff --git a/edited.txt b/edited.txt\nindex d348a97..71658b2 100644\n--- a/edited.txt\n+++ b/edited.txt\n@@ -7,7 +7,7 @@\n 107\n 108\n 109\n-110\n+ten\n 111\n 112\n 113\ndiff --git a/library b/library\nindex 42e79d1..48e6496 160000\n--- a/library\n+++ b/library\n@@ -1 +1 @@\n-Subproject commit 42e79d167db2fa0dc45ae120637b3cbc717ab926\n+Subproject commit 48e649613fc8364fc1ef88c6d310178de7a5ef74\ndiff --git a/line-ends.txt b/line-ends.txt\nindex 4e349b5..73b5496 100644\n--- a/line-ends.txt\n+++ b/line-ends.txt\n@@ -1,2 +1,2 @@\n-one\r\n+one\n two\r\ndiff --git a/no-newline.txt b/no-newline.txt\nindex bce351e..5fd7405 100644\n--- a/no-newline.txt\n+++ b/no-newline.txt\n@@ -1,2 +1,2 @@\n same\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\ndiff --git a/src/app.ts b/src/app.ts\nindex 4e98031..e6ce98c 100644\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -18,7 +18,7 @@ function main() {\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\ndiff --git a/two-places.txt b/two-places.txt\nindex 1c99002..515da32 100644\n--- a/two-places.txt\n+++ b/two-places.txt\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n@@ -32,7 +32,7 @@\n 32\n 33\n 34\n-35\n+thirty-five\n 36\n 37\n 38\ndiff --git a/windows.txt b/windows.txt\nindex e1587ff..d48bcb7 100644\n--- a/windows.txt\n+++ b/windows.txt\n@@ -1,3 +1,3 @@\n one\r\n-two\r\n+2\r\n three\r\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts two-places.txt windows.txt": [
        0,
        ":a \"b\"\t\\\u0001.txt\u00002\napp/[id]/page.tsx\u00002\napp/i/page.tsx\u00002\nblank.txt\u00003\ndashes.sql\u00001\ndocs/仕様 書.md\u00002\nedited.txt\u000020\nline-ends.txt\u00002\nno-newline.txt\u00002\nsrc/app.ts\u000032\ntwo-places.txt\u000040\nwindows.txt\u00003\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --cached --": [
        0,
        ":100644 100644 d348a97 d348a97 R100\u0000edited-before.txt\u0000edited.txt\u0000:100644 100644 0ff3bbb 0ff3bbb R100\u0000renamed-before.txt\u0000renamed.txt\u0000:000000 100644 0000000 19d9cc8 A\u0000staged.ts\u00000\t0\t\u0000edited-before.txt\u0000edited.txt\u00000\t0\t\u0000renamed-before.txt\u0000renamed.txt\u00001\t0\tstaged.ts\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- staged.ts": [
        0,
        "diff --git a/staged.ts b/staged.ts\nnew file mode 100644\nindex 0000000..19d9cc8\n--- /dev/null\n+++ b/staged.ts\n@@ -0,0 +1 @@\n+staged\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --cached --count -z -I -e  -- staged.ts": [
        0,
        "staged.ts\u00001\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --no-walk=unsorted --format=%H%n%P%n%h %s HEAD --": [
        0,
        "b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626\n7db4952690f0e6f77f63fe597109949fd5884327\nb7fcefc feature\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 7db4952690f0e6f77f63fe597109949fd5884327 b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 --": [
        0,
        ":000000 100644 0000000 d0fe822 A\u0000committed.ts\u00001\t0\tcommitted.ts\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 7db4952690f0e6f77f63fe597109949fd5884327 b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 -- committed.ts": [
        0,
        "diff --git a/committed.ts b/committed.ts\nnew file mode 100644\nindex 0000000..d0fe822\n--- /dev/null\n+++ b/committed.ts\n@@ -0,0 +1 @@\n+committed\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 -- committed.ts": [
        0,
        "b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626:committed.ts\u00001\n",
        ""
      ],
      "/repo/src> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo/src> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo/src> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo/src> rm -rf /record": [
        0,
        "",
        ""
      ],
      "/repo> git show --no-color --no-textconv :0:staged.ts": [
        0,
        "staged\n",
        ""
      ],
      "/repo> git for-each-ref --sort=-committerdate --count=100 --format=%(refname:lstrip=2) %(symref) refs/heads refs/remotes": [
        0,
        "feature \nmain \norigin/HEAD refs/remotes/origin/main\norigin/main \n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --max-count=50 --format=%H %h %s HEAD --": [
        0,
        "b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 b7fcefc feature\n7db4952690f0e6f77f63fe597109949fd5884327 7db4952 submodule\nc4cdabffb63e8dc4feb93ffac757e002a4a32893 c4cdabf base\n",
        ""
      ],
      "/repo> git ls-files --cached --others --exclude-standard --deduplicate -z": [
        0,
        "docs/が.md\u0000empty.ts\u0000nested/\u0000new.png\u0000new.ts\u0000outside\u0000say \"hi\"\tnow\\.txt\u0000日本 語.md\u0000.gitignore\u0000:a \"b\"\t\\\u0001.txt\u0000app/[id]/page.tsx\u0000app/i/page.tsx\u0000becomes-link.txt\u0000blank.txt\u0000committed.ts\u0000dashes.sql\u0000deleted.txt\u0000docs/仕様 書.md\u0000edited.txt\u0000image.png\u0000library\u0000line-ends.txt\u0000mode.sh\u0000no-newline.txt\u0000renamed.txt\u0000src/app.ts\u0000staged.ts\u0000two-places.txt\u0000windows.txt\u0000",
        ""
      ]
    },
    "folders": {
      "/repo/docs/": [
        {
          "name": "が.md",
          "kind": "file",
          "size": 4,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "仕様 書.md",
          "kind": "file",
          "size": 8,
          "mtimeMs": 0,
          "isLink": false
        }
      ],
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": ".gitignore",
          "kind": "file",
          "size": 6,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": ":a \"b\"\t\\\u0001.txt",
          "kind": "file",
          "size": 10,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "app",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "becomes-link.txt",
          "kind": "other",
          "size": 0,
          "mtimeMs": 0,
          "isLink": true
        },
        {
          "name": "blank.txt",
          "kind": "file",
          "size": 5,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "build.log",
          "kind": "file",
          "size": 8,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "committed.ts",
          "kind": "file",
          "size": 10,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "dashes.sql",
          "kind": "file",
          "size": 9,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "docs",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "edited.txt",
          "kind": "file",
          "size": 80,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "empty.ts",
          "kind": "file",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "image.png",
          "kind": "file",
          "size": 3,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "library",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "line-ends.txt",
          "kind": "file",
          "size": 9,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "mode.sh",
          "kind": "file",
          "size": 10,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "nested",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "new.png",
          "kind": "file",
          "size": 3,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "new.ts",
          "kind": "file",
          "size": 8,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "no-newline.txt",
          "kind": "file",
          "size": 8,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "outside",
          "kind": "other",
          "size": 0,
          "mtimeMs": 0,
          "isLink": true
        },
        {
          "name": "renamed.txt",
          "kind": "file",
          "size": 51,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "say \"hi\"\tnow\\.txt",
          "kind": "file",
          "size": 3,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "src",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "staged.ts",
          "kind": "file",
          "size": 7,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "two-places.txt",
          "kind": "file",
          "size": 123,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "windows.txt",
          "kind": "file",
          "size": 15,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "日本 語.md",
          "kind": "file",
          "size": 4,
          "mtimeMs": 0,
          "isLink": false
        }
      ],
      "/repo/src": [
        {
          "name": "app.ts",
          "kind": "file",
          "size": 105,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {
      "/repo/docs/が.md": "が\n",
      "/repo/new.png": "a\u0000b",
      "/repo/new.ts": "one\r\ntwo",
      "/repo/say \"hi\"\tnow\\.txt": "hi\n",
      "/repo/日本 語.md": "は\n"
    }
  },
  "many kinds, own settings": {
    "runs": {
      "/repo/src> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "feature\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "b7fcefc\n",
        ""
      ],
      "/repo> git for-each-ref --format=%(refname) %(symref) refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/main refs/heads/master": [
        0,
        "refs/heads/main \nrefs/remotes/origin/HEAD refs/remotes/origin/main\nrefs/remotes/origin/main \n",
        ""
      ],
      "/repo> git merge-base HEAD refs/remotes/origin/HEAD": [
        0,
        "7db4952690f0e6f77f63fe597109949fd5884327\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo/src> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo/src> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 7db4952690f0e6f77f63fe597109949fd5884327 --": [
        0,
        ":100644 100644 1275430 0000000 M\u0000:a \"b\"\t\\\u0001.txt\u0000:100644 100644 f522bd4 0000000 M\u0000app/[id]/page.tsx\u0000:100644 100644 3d93859 0000000 M\u0000app/i/page.tsx\u0000:100644 120000 814f4a4 0000000 T\u0000becomes-link.txt\u0000:100644 100644 a1a53b5 0000000 M\u0000blank.txt\u0000:000000 100644 0000000 d0fe822 A\u0000committed.ts\u0000:100644 100644 8d44343 0000000 M\u0000dashes.sql\u0000:100644 000000 286c5f5 0000000 D\u0000deleted.txt\u0000:100644 100644 24769dc 0000000 M\u0000docs/仕様 書.md\u0000:100644 100644 d348a97 71658b2 R095\u0000edited-before.txt\u0000edited.txt\u0000:100644 100644 20b5be9 0000000 M\u0000image.png\u0000:160000 160000 42e79d1 0000000 M\u0000library\u0000:100644 100644 4e349b5 0000000 M\u0000line-ends.txt\u0000:100644 100755 1a24852 0000000 M\u0000mode.sh\u0000:100644 100644 bce351e 0000000 M\u0000no-newline.txt\u0000:100644 100644 0ff3bbb 0ff3bbb R100\u0000renamed-before.txt\u0000renamed.txt\u0000:100644 100644 4e98031 0000000 M\u0000src/app.ts\u0000:000000 100644 0000000 19d9cc8 A\u0000staged.ts\u0000:100644 100644 1c99002 0000000 M\u0000two-places.txt\u0000:100644 100644 e1587ff 0000000 M\u0000windows.txt\u00001\t0\t:a \"b\"\t\\\u0001.txt\u00001\t0\tapp/[id]/page.tsx\u00001\t0\tapp/i/page.tsx\u00001\t2\tbecomes-link.txt\u00001\t1\tblank.txt\u00001\t0\tcommitted.ts\u00000\t1\tdashes.sql\u00000\t1\tdeleted.txt\u00001\t0\tdocs/仕様 書.md\u00001\t1\t\u0000edited-before.txt\u0000edited.txt\u0000-\t-\timage.png\u00001\t1\tlibrary\u00001\t1\tline-ends.txt\u00000\t0\tmode.sh\u00001\t1\tno-newline.txt\u00000\t0\t\u0000renamed-before.txt\u0000renamed.txt\u00001\t1\tsrc/app.ts\u00001\t0\tstaged.ts\u00002\t2\ttwo-places.txt\u00001\t1\twindows.txt\u0000",
        ""
      ],
      "/repo> git ls-files --unmerged -z": [
        0,
        "",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "docs/が.md\u0000empty.ts\u0000nested/\u0000new.png\u0000new.ts\u0000outside\u0000say \"hi\"\tnow\\.txt\u0000日本 語.md\u0000",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --untracked --count -z -I -e  -- docs/が.md new.png new.ts say \"hi\"\tnow\\.txt 日本 語.md": [
        0,
        "docs/が.md\u00001\nnew.ts\u00002\nsay \"hi\"\tnow\\.txt\u00001\n日本 語.md\u00001\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 7db4952690f0e6f77f63fe597109949fd5884327 -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt committed.ts dashes.sql docs/仕様 書.md edited-before.txt edited.txt library line-ends.txt no-newline.txt src/app.ts staged.ts two-places.txt windows.txt": [
        0,
        "diff --git \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\" \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\nindex 1275430..a67a12a 100644\n--- \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n+++ \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n@@ -1 +1,2 @@\n same\n+more\ndiff --git a/app/[id]/page.tsx b/app/[id]/page.tsx\nindex f522bd4..604a2c6 100644\n--- a/app/[id]/page.tsx\n+++ b/app/[id]/page.tsx\n@@ -1 +1,2 @@\n page\n+more\ndiff --git a/app/i/page.tsx b/app/i/page.tsx\nindex 3d93859..ea19cd9 100644\n--- a/app/i/page.tsx\n+++ b/app/i/page.tsx\n@@ -1 +1,2 @@\n other page\n+more\ndiff --git a/becomes-link.txt b/becomes-link.txt\ndeleted file mode 100644\nindex 814f4a4..0000000\n--- a/becomes-link.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\ndiff --git a/becomes-link.txt b/becomes-link.txt\nnew file mode 120000\nindex 0000000..33b030c\n--- /dev/null\n+++ b/becomes-link.txt\n@@ -0,0 +1 @@\n+mode.sh\n\\ No newline at end of file\ndiff --git a/blank.txt b/blank.txt\nindex a1a53b5..bc8fe6d 100644\n--- a/blank.txt\n+++ b/blank.txt\n@@ -1,3 +1,3 @@\n a\n\n-b\n+c\ndiff --git a/committed.ts b/committed.ts\nnew file mode 100644\nindex 0000000..d0fe822\n--- /dev/null\n+++ b/committed.ts\n@@ -0,0 +1 @@\n+committed\ndiff --git a/dashes.sql b/dashes.sql\nindex 8d44343..82198ea 100644\n--- a/dashes.sql\n+++ b/dashes.sql\n@@ -1,2 +1 @@\n--- a comment\n select 1\ndiff --git a/docs/仕様 書.md b/docs/仕様 書.md\nindex 24769dc..9baf4bf 100644\n--- a/docs/仕様 書.md\t\n+++ b/docs/仕様 書.md\t\n@@ -1 +1,2 @@\n は\n+が\ndiff --git a/edited-before.txt b/edited.txt\nsimilarity index 95%\nrename from edited-before.txt\nrename to edited.txt\nindex d348a97..71658b2 100644\n--- a/edited-before.txt\n+++ b/edited.txt\n@@ -7,7 +7,7 @@\n 107\n 108\n 109\n-110\n+ten\n 111\n 112\n 113\ndiff --git a/library b/library\nindex 42e79d1..48e6496 160000\n--- a/library\n+++ b/library\n@@ -1 +1 @@\n-Subproject commit 42e79d167db2fa0dc45ae120637b3cbc717ab926\n+Subproject commit 48e649613fc8364fc1ef88c6d310178de7a5ef74\ndiff --git a/line-ends.txt b/line-ends.txt\nindex 4e349b5..73b5496 100644\n--- a/line-ends.txt\n+++ b/line-ends.txt\n@@ -1,2 +1,2 @@\n-one\r\n+one\n two\r\ndiff --git a/no-newline.txt b/no-newline.txt\nindex bce351e..5fd7405 100644\n--- a/no-newline.txt\n+++ b/no-newline.txt\n@@ -1,2 +1,2 @@\n same\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\ndiff --git a/src/app.ts b/src/app.ts\nindex 4e98031..e6ce98c 100644\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -18,7 +18,7 @@ function main() {\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\ndiff --git a/staged.ts b/staged.ts\nnew file mode 100644\nindex 0000000..19d9cc8\n--- /dev/null\n+++ b/staged.ts\n@@ -0,0 +1 @@\n+staged\ndiff --git a/two-places.txt b/two-places.txt\nindex 1c99002..515da32 100644\n--- a/two-places.txt\n+++ b/two-places.txt\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n@@ -32,7 +32,7 @@\n 32\n 33\n 34\n-35\n+thirty-five\n 36\n 37\n 38\ndiff --git a/windows.txt b/windows.txt\nindex e1587ff..d48bcb7 100644\n--- a/windows.txt\n+++ b/windows.txt\n@@ -1,3 +1,3 @@\n one\r\n-two\r\n+2\r\n three\r\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt committed.ts dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts staged.ts two-places.txt windows.txt": [
        0,
        ":a \"b\"\t\\\u0001.txt\u00002\napp/[id]/page.tsx\u00002\napp/i/page.tsx\u00002\nblank.txt\u00003\ncommitted.ts\u00001\ndashes.sql\u00001\ndocs/仕様 書.md\u00002\nedited.txt\u000020\nline-ends.txt\u00002\nno-newline.txt\u00002\nsrc/app.ts\u000032\nstaged.ts\u00001\ntwo-places.txt\u000040\nwindows.txt\u00003\n",
        ""
      ],
      "/repo/src> rm -rf /record": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":100644 100644 1275430 0000000 M\u0000:a \"b\"\t\\\u0001.txt\u0000:100644 100644 f522bd4 0000000 M\u0000app/[id]/page.tsx\u0000:100644 100644 3d93859 0000000 M\u0000app/i/page.tsx\u0000:100644 120000 814f4a4 0000000 T\u0000becomes-link.txt\u0000:100644 100644 a1a53b5 0000000 M\u0000blank.txt\u0000:100644 100644 8d44343 0000000 M\u0000dashes.sql\u0000:100644 000000 286c5f5 0000000 D\u0000deleted.txt\u0000:100644 100644 24769dc 0000000 M\u0000docs/仕様 書.md\u0000:100644 100644 d348a97 0000000 M\u0000edited.txt\u0000:100644 100644 20b5be9 0000000 M\u0000image.png\u0000:160000 160000 42e79d1 0000000 M\u0000library\u0000:100644 100644 4e349b5 0000000 M\u0000line-ends.txt\u0000:100644 100755 1a24852 0000000 M\u0000mode.sh\u0000:100644 100644 bce351e 0000000 M\u0000no-newline.txt\u0000:100644 100644 4e98031 0000000 M\u0000src/app.ts\u0000:100644 100644 1c99002 0000000 M\u0000two-places.txt\u0000:100644 100644 e1587ff 0000000 M\u0000windows.txt\u00001\t0\t:a \"b\"\t\\\u0001.txt\u00001\t0\tapp/[id]/page.tsx\u00001\t0\tapp/i/page.tsx\u00001\t2\tbecomes-link.txt\u00001\t1\tblank.txt\u00000\t1\tdashes.sql\u00000\t1\tdeleted.txt\u00001\t0\tdocs/仕様 書.md\u00001\t1\tedited.txt\u0000-\t-\timage.png\u00001\t1\tlibrary\u00001\t1\tline-ends.txt\u00000\t0\tmode.sh\u00001\t1\tno-newline.txt\u00001\t1\tsrc/app.ts\u00002\t2\ttwo-places.txt\u00001\t1\twindows.txt\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --ours -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts two-places.txt windows.txt": [
        0,
        "diff --git \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\" \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\nindex 1275430..a67a12a 100644\n--- \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n+++ \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n@@ -1 +1,2 @@\n same\n+more\ndiff --git a/app/[id]/page.tsx b/app/[id]/page.tsx\nindex f522bd4..604a2c6 100644\n--- a/app/[id]/page.tsx\n+++ b/app/[id]/page.tsx\n@@ -1 +1,2 @@\n page\n+more\ndiff --git a/app/i/page.tsx b/app/i/page.tsx\nindex 3d93859..ea19cd9 100644\n--- a/app/i/page.tsx\n+++ b/app/i/page.tsx\n@@ -1 +1,2 @@\n other page\n+more\ndiff --git a/becomes-link.txt b/becomes-link.txt\ndeleted file mode 100644\nindex 814f4a4..0000000\n--- a/becomes-link.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\ndiff --git a/becomes-link.txt b/becomes-link.txt\nnew file mode 120000\nindex 0000000..33b030c\n--- /dev/null\n+++ b/becomes-link.txt\n@@ -0,0 +1 @@\n+mode.sh\n\\ No newline at end of file\ndiff --git a/blank.txt b/blank.txt\nindex a1a53b5..bc8fe6d 100644\n--- a/blank.txt\n+++ b/blank.txt\n@@ -1,3 +1,3 @@\n a\n\n-b\n+c\ndiff --git a/dashes.sql b/dashes.sql\nindex 8d44343..82198ea 100644\n--- a/dashes.sql\n+++ b/dashes.sql\n@@ -1,2 +1 @@\n--- a comment\n select 1\ndiff --git a/docs/仕様 書.md b/docs/仕様 書.md\nindex 24769dc..9baf4bf 100644\n--- a/docs/仕様 書.md\t\n+++ b/docs/仕様 書.md\t\n@@ -1 +1,2 @@\n は\n+が\ndiff --git a/edited.txt b/edited.txt\nindex d348a97..71658b2 100644\n--- a/edited.txt\n+++ b/edited.txt\n@@ -7,7 +7,7 @@\n 107\n 108\n 109\n-110\n+ten\n 111\n 112\n 113\ndiff --git a/library b/library\nindex 42e79d1..48e6496 160000\n--- a/library\n+++ b/library\n@@ -1 +1 @@\n-Subproject commit 42e79d167db2fa0dc45ae120637b3cbc717ab926\n+Subproject commit 48e649613fc8364fc1ef88c6d310178de7a5ef74\ndiff --git a/line-ends.txt b/line-ends.txt\nindex 4e349b5..73b5496 100644\n--- a/line-ends.txt\n+++ b/line-ends.txt\n@@ -1,2 +1,2 @@\n-one\r\n+one\n two\r\ndiff --git a/no-newline.txt b/no-newline.txt\nindex bce351e..5fd7405 100644\n--- a/no-newline.txt\n+++ b/no-newline.txt\n@@ -1,2 +1,2 @@\n same\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\ndiff --git a/src/app.ts b/src/app.ts\nindex 4e98031..e6ce98c 100644\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -18,7 +18,7 @@ function main() {\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\ndiff --git a/two-places.txt b/two-places.txt\nindex 1c99002..515da32 100644\n--- a/two-places.txt\n+++ b/two-places.txt\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n@@ -32,7 +32,7 @@\n 32\n 33\n 34\n-35\n+thirty-five\n 36\n 37\n 38\ndiff --git a/windows.txt b/windows.txt\nindex e1587ff..d48bcb7 100644\n--- a/windows.txt\n+++ b/windows.txt\n@@ -1,3 +1,3 @@\n one\r\n-two\r\n+2\r\n three\r\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts two-places.txt windows.txt": [
        0,
        ":a \"b\"\t\\\u0001.txt\u00002\napp/[id]/page.tsx\u00002\napp/i/page.tsx\u00002\nblank.txt\u00003\ndashes.sql\u00001\ndocs/仕様 書.md\u00002\nedited.txt\u000020\nline-ends.txt\u00002\nno-newline.txt\u00002\nsrc/app.ts\u000032\ntwo-places.txt\u000040\nwindows.txt\u00003\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --no-walk=unsorted --format=%H%n%P%n%h %s HEAD --": [
        0,
        "b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626\n7db4952690f0e6f77f63fe597109949fd5884327\nb7fcefc feature\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 7db4952690f0e6f77f63fe597109949fd5884327 b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 --": [
        0,
        ":000000 100644 0000000 d0fe822 A\u0000committed.ts\u00001\t0\tcommitted.ts\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 7db4952690f0e6f77f63fe597109949fd5884327 b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 -- committed.ts": [
        0,
        "diff --git a/committed.ts b/committed.ts\nnew file mode 100644\nindex 0000000..d0fe822\n--- /dev/null\n+++ b/committed.ts\n@@ -0,0 +1 @@\n+committed\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 -- committed.ts": [
        0,
        "b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626:committed.ts\u00001\n",
        ""
      ],
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --max-count=50 --format=%H %h %s HEAD --": [
        0,
        "b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 b7fcefc feature\n7db4952690f0e6f77f63fe597109949fd5884327 7db4952 submodule\nc4cdabffb63e8dc4feb93ffac757e002a4a32893 c4cdabf base\n",
        ""
      ]
    },
    "folders": {
      "/repo/docs/": [
        {
          "name": "が.md",
          "kind": "file",
          "size": 4,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "仕様 書.md",
          "kind": "file",
          "size": 8,
          "mtimeMs": 0,
          "isLink": false
        }
      ],
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": ".gitignore",
          "kind": "file",
          "size": 6,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": ":a \"b\"\t\\\u0001.txt",
          "kind": "file",
          "size": 10,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "app",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "becomes-link.txt",
          "kind": "other",
          "size": 0,
          "mtimeMs": 0,
          "isLink": true
        },
        {
          "name": "blank.txt",
          "kind": "file",
          "size": 5,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "build.log",
          "kind": "file",
          "size": 8,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "committed.ts",
          "kind": "file",
          "size": 10,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "dashes.sql",
          "kind": "file",
          "size": 9,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "docs",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "edited.txt",
          "kind": "file",
          "size": 80,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "empty.ts",
          "kind": "file",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "image.png",
          "kind": "file",
          "size": 3,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "library",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "line-ends.txt",
          "kind": "file",
          "size": 9,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "mode.sh",
          "kind": "file",
          "size": 10,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "nested",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "new.png",
          "kind": "file",
          "size": 3,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "new.ts",
          "kind": "file",
          "size": 8,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "no-newline.txt",
          "kind": "file",
          "size": 8,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "outside",
          "kind": "other",
          "size": 0,
          "mtimeMs": 0,
          "isLink": true
        },
        {
          "name": "renamed.txt",
          "kind": "file",
          "size": 51,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "say \"hi\"\tnow\\.txt",
          "kind": "file",
          "size": 3,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "src",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "staged.ts",
          "kind": "file",
          "size": 7,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "two-places.txt",
          "kind": "file",
          "size": 123,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "windows.txt",
          "kind": "file",
          "size": 15,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "日本 語.md",
          "kind": "file",
          "size": 4,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {
      "/repo/docs/が.md": "が\n",
      "/repo/new.png": "a\u0000b",
      "/repo/new.ts": "one\r\ntwo",
      "/repo/say \"hi\"\tnow\\.txt": "hi\n",
      "/repo/日本 語.md": "は\n"
    }
  },
  "commits": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "feature\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "f55d01d\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --no-walk=unsorted --format=%H%n%P%n%h %s HEAD --": [
        0,
        "f55d01de35fcc9121076543675b39bbd19b2b238\n7c90efb6d6cd385589c90ab1a98969c440feb48f\nf55d01d nothing\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 7c90efb6d6cd385589c90ab1a98969c440feb48f f55d01de35fcc9121076543675b39bbd19b2b238 --": [
        0,
        "",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --max-count=50 --format=%H %h %s HEAD --": [
        0,
        "f55d01de35fcc9121076543675b39bbd19b2b238 f55d01d nothing\n7c90efb6d6cd385589c90ab1a98969c440feb48f 7c90efb Merge branch 'side' into feature\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee 5e74178 Every \"kind\" of\tchange 設定\nf5d7daee42401842b1879a7362d31798e9c82702 f5d7dae side\nb7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 b7fcefc feature\n7db4952690f0e6f77f63fe597109949fd5884327 7db4952 submodule\nc4cdabffb63e8dc4feb93ffac757e002a4a32893 c4cdabf base\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --no-walk=unsorted --format=%H%n%P%n%h %s 7c90efb6d6cd385589c90ab1a98969c440feb48f HEAD --": [
        0,
        "7c90efb6d6cd385589c90ab1a98969c440feb48f\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee f5d7daee42401842b1879a7362d31798e9c82702\n7c90efb Merge branch 'side' into feature\nf55d01de35fcc9121076543675b39bbd19b2b238\n7c90efb6d6cd385589c90ab1a98969c440feb48f\nf55d01d nothing\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 5e74178581eaf737720c6c4b6ce0aabe1bf178ee 7c90efb6d6cd385589c90ab1a98969c440feb48f --": [
        0,
        ":000000 100644 0000000 2299c37 A\u0000side.ts\u00001\t0\tside.ts\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 5e74178581eaf737720c6c4b6ce0aabe1bf178ee 7c90efb6d6cd385589c90ab1a98969c440feb48f -- side.ts": [
        0,
        "diff --git a/side.ts b/side.ts\nnew file mode 100644\nindex 0000000..2299c37\n--- /dev/null\n+++ b/side.ts\n@@ -0,0 +1 @@\n+side\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  7c90efb6d6cd385589c90ab1a98969c440feb48f -- side.ts": [
        0,
        "7c90efb6d6cd385589c90ab1a98969c440feb48f:side.ts\u00001\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --no-walk=unsorted --format=%H%n%P%n%h %s 5e74178581eaf737720c6c4b6ce0aabe1bf178ee HEAD --": [
        0,
        "5e74178581eaf737720c6c4b6ce0aabe1bf178ee\nb7fcefcafd02a494b9b3cefc5cd0c218cbdd5626\n5e74178 Every \"kind\" of\tchange 設定\nf55d01de35fcc9121076543675b39bbd19b2b238\n7c90efb6d6cd385589c90ab1a98969c440feb48f\nf55d01d nothing\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 5e74178581eaf737720c6c4b6ce0aabe1bf178ee --": [
        0,
        ":100644 100644 1275430 a67a12a M\u0000:a \"b\"\t\\\u0001.txt\u0000:100644 100644 f522bd4 604a2c6 M\u0000app/[id]/page.tsx\u0000:100644 100644 3d93859 ea19cd9 M\u0000app/i/page.tsx\u0000:100644 120000 814f4a4 33b030c T\u0000becomes-link.txt\u0000:100644 100644 a1a53b5 bc8fe6d M\u0000blank.txt\u0000:100644 100644 8d44343 82198ea M\u0000dashes.sql\u0000:100644 000000 286c5f5 0000000 D\u0000deleted.txt\u0000:000000 100644 0000000 2ea22df A\u0000docs/が.md\u0000:100644 100644 24769dc 9baf4bf M\u0000docs/仕様 書.md\u0000:100644 100644 d348a97 71658b2 R095\u0000edited-before.txt\u0000edited.txt\u0000:000000 100644 0000000 e69de29 A\u0000empty.ts\u0000:100644 100644 20b5be9 88f3700 M\u0000image.png\u0000:160000 160000 42e79d1 48e6496 M\u0000library\u0000:100644 100644 4e349b5 73b5496 M\u0000line-ends.txt\u0000:100644 100755 1a24852 1a24852 M\u0000mode.sh\u0000:000000 100644 0000000 20b5be9 A\u0000new.png\u0000:000000 100644 0000000 10a8703 A\u0000new.ts\u0000:100644 100644 bce351e 5fd7405 M\u0000no-newline.txt\u0000:000000 120000 0000000 34ed534 A\u0000outside\u0000:100644 100644 0ff3bbb 0ff3bbb R100\u0000renamed-before.txt\u0000renamed.txt\u0000:000000 100644 0000000 45b983b A\u0000say \"hi\"\tnow\\.txt\u0000:100644 100644 4e98031 e6ce98c M\u0000src/app.ts\u0000:000000 100644 0000000 19d9cc8 A\u0000staged.ts\u0000:100644 100644 1c99002 515da32 M\u0000two-places.txt\u0000:100644 100644 e1587ff d48bcb7 M\u0000windows.txt\u0000:000000 100644 0000000 24769dc A\u0000日本 語.md\u00001\t0\t:a \"b\"\t\\\u0001.txt\u00001\t0\tapp/[id]/page.tsx\u00001\t0\tapp/i/page.tsx\u00001\t2\tbecomes-link.txt\u00001\t1\tblank.txt\u00000\t1\tdashes.sql\u00000\t1\tdeleted.txt\u00001\t0\tdocs/が.md\u00001\t0\tdocs/仕様 書.md\u00001\t1\t\u0000edited-before.txt\u0000edited.txt\u00000\t0\tempty.ts\u0000-\t-\timage.png\u00001\t1\tlibrary\u00001\t1\tline-ends.txt\u00000\t0\tmode.sh\u0000-\t-\tnew.png\u00002\t0\tnew.ts\u00001\t1\tno-newline.txt\u00001\t0\toutside\u00000\t0\t\u0000renamed-before.txt\u0000renamed.txt\u00001\t0\tsay \"hi\"\tnow\\.txt\u00001\t1\tsrc/app.ts\u00001\t0\tstaged.ts\u00002\t2\ttwo-places.txt\u00001\t1\twindows.txt\u00001\t0\t日本 語.md\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 b7fcefcafd02a494b9b3cefc5cd0c218cbdd5626 5e74178581eaf737720c6c4b6ce0aabe1bf178ee -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql docs/が.md docs/仕様 書.md edited-before.txt edited.txt library line-ends.txt new.ts no-newline.txt outside say \"hi\"\tnow\\.txt src/app.ts staged.ts two-places.txt windows.txt 日本 語.md": [
        0,
        "diff --git \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\" \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\nindex 1275430..a67a12a 100644\n--- \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n+++ \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n@@ -1 +1,2 @@\n same\n+more\ndiff --git a/app/[id]/page.tsx b/app/[id]/page.tsx\nindex f522bd4..604a2c6 100644\n--- a/app/[id]/page.tsx\n+++ b/app/[id]/page.tsx\n@@ -1 +1,2 @@\n page\n+more\ndiff --git a/app/i/page.tsx b/app/i/page.tsx\nindex 3d93859..ea19cd9 100644\n--- a/app/i/page.tsx\n+++ b/app/i/page.tsx\n@@ -1 +1,2 @@\n other page\n+more\ndiff --git a/becomes-link.txt b/becomes-link.txt\ndeleted file mode 100644\nindex 814f4a4..0000000\n--- a/becomes-link.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\ndiff --git a/becomes-link.txt b/becomes-link.txt\nnew file mode 120000\nindex 0000000..33b030c\n--- /dev/null\n+++ b/becomes-link.txt\n@@ -0,0 +1 @@\n+mode.sh\n\\ No newline at end of file\ndiff --git a/blank.txt b/blank.txt\nindex a1a53b5..bc8fe6d 100644\n--- a/blank.txt\n+++ b/blank.txt\n@@ -1,3 +1,3 @@\n a\n \n-b\n+c\ndiff --git a/dashes.sql b/dashes.sql\nindex 8d44343..82198ea 100644\n--- a/dashes.sql\n+++ b/dashes.sql\n@@ -1,2 +1 @@\n--- a comment\n select 1\ndiff --git a/docs/が.md b/docs/が.md\nnew file mode 100644\nindex 0000000..2ea22df\n--- /dev/null\n+++ b/docs/が.md\n@@ -0,0 +1 @@\n+が\ndiff --git a/docs/仕様 書.md b/docs/仕様 書.md\nindex 24769dc..9baf4bf 100644\n--- a/docs/仕様 書.md\t\n+++ b/docs/仕様 書.md\t\n@@ -1 +1,2 @@\n は\n+が\ndiff --git a/edited-before.txt b/edited.txt\nsimilarity index 95%\nrename from edited-before.txt\nrename to edited.txt\nindex d348a97..71658b2 100644\n--- a/edited-before.txt\n+++ b/edited.txt\n@@ -7,7 +7,7 @@\n 107\n 108\n 109\n-110\n+ten\n 111\n 112\n 113\ndiff --git a/library b/library\nindex 42e79d1..48e6496 160000\n--- a/library\n+++ b/library\n@@ -1 +1 @@\n-Subproject commit 42e79d167db2fa0dc45ae120637b3cbc717ab926\n+Subproject commit 48e649613fc8364fc1ef88c6d310178de7a5ef74\ndiff --git a/line-ends.txt b/line-ends.txt\nindex 4e349b5..73b5496 100644\n--- a/line-ends.txt\n+++ b/line-ends.txt\n@@ -1,2 +1,2 @@\n-one\r\n+one\n two\r\ndiff --git a/new.ts b/new.ts\nnew file mode 100644\nindex 0000000..10a8703\n--- /dev/null\n+++ b/new.ts\n@@ -0,0 +1,2 @@\n+one\r\n+two\n\\ No newline at end of file\ndiff --git a/no-newline.txt b/no-newline.txt\nindex bce351e..5fd7405 100644\n--- a/no-newline.txt\n+++ b/no-newline.txt\n@@ -1,2 +1,2 @@\n same\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\ndiff --git a/outside b/outside\nnew file mode 120000\nindex 0000000..34ed534\n--- /dev/null\n+++ b/outside\n@@ -0,0 +1 @@\n+/etc\n\\ No newline at end of file\ndiff --git \"a/say \\\"hi\\\"\\tnow\\\\.txt\" \"b/say \\\"hi\\\"\\tnow\\\\.txt\"\nnew file mode 100644\nindex 0000000..45b983b\n--- /dev/null\n+++ \"b/say \\\"hi\\\"\\tnow\\\\.txt\"\t\n@@ -0,0 +1 @@\n+hi\ndiff --git a/src/app.ts b/src/app.ts\nindex 4e98031..e6ce98c 100644\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -18,7 +18,7 @@ function main() {\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\ndiff --git a/staged.ts b/staged.ts\nnew file mode 100644\nindex 0000000..19d9cc8\n--- /dev/null\n+++ b/staged.ts\n@@ -0,0 +1 @@\n+staged\ndiff --git a/two-places.txt b/two-places.txt\nindex 1c99002..515da32 100644\n--- a/two-places.txt\n+++ b/two-places.txt\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n@@ -32,7 +32,7 @@\n 32\n 33\n 34\n-35\n+thirty-five\n 36\n 37\n 38\ndiff --git a/windows.txt b/windows.txt\nindex e1587ff..d48bcb7 100644\n--- a/windows.txt\n+++ b/windows.txt\n@@ -1,3 +1,3 @@\n one\r\n-two\r\n+2\r\n three\r\ndiff --git a/日本 語.md b/日本 語.md\nnew file mode 100644\nindex 0000000..24769dc\n--- /dev/null\n+++ b/日本 語.md\t\n@@ -0,0 +1 @@\n+は\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  5e74178581eaf737720c6c4b6ce0aabe1bf178ee -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql docs/が.md docs/仕様 書.md edited.txt library line-ends.txt new.ts no-newline.txt outside say \"hi\"\tnow\\.txt src/app.ts staged.ts two-places.txt windows.txt 日本 語.md": [
        0,
        "5e74178581eaf737720c6c4b6ce0aabe1bf178ee::a \"b\"\t\\\u0001.txt\u00002\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:app/[id]/page.tsx\u00002\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:app/i/page.tsx\u00002\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:blank.txt\u00003\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:dashes.sql\u00001\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:docs/が.md\u00001\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:docs/仕様 書.md\u00002\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:edited.txt\u000020\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:line-ends.txt\u00002\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:new.ts\u00002\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:no-newline.txt\u00002\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:say \"hi\"\tnow\\.txt\u00001\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:src/app.ts\u000032\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:staged.ts\u00001\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:two-places.txt\u000040\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:windows.txt\u00003\n5e74178581eaf737720c6c4b6ce0aabe1bf178ee:日本 語.md\u00001\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --no-walk=unsorted --format=%H%n%P%n%h %s c4cdabffb63e8dc4feb93ffac757e002a4a32893 HEAD --": [
        0,
        "c4cdabffb63e8dc4feb93ffac757e002a4a32893\n\nc4cdabf base\nf55d01de35fcc9121076543675b39bbd19b2b238\n7c90efb6d6cd385589c90ab1a98969c440feb48f\nf55d01d nothing\n",
        ""
      ],
      "/repo> git cat-file commit c4cdabffb63e8dc4feb93ffac757e002a4a32893": [
        0,
        "tree 36419a286185d4d1fba159772bd0c217aade912a\nauthor a <a@a> 1798761600 +0000\ncommitter a <a@a> 1798761600 +0000\n\nbase\n",
        ""
      ],
      "/repo> git hash-object -t tree /dev/null": [
        0,
        "4b825dc642cb6eb9a060e54bf8d69288fbee4904\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 4b825dc642cb6eb9a060e54bf8d69288fbee4904 c4cdabffb63e8dc4feb93ffac757e002a4a32893 --": [
        0,
        ":000000 100644 0000000 397b4a7 A\u0000.gitignore\u0000:000000 100644 0000000 1275430 A\u0000:a \"b\"\t\\\u0001.txt\u0000:000000 100644 0000000 f522bd4 A\u0000app/[id]/page.tsx\u0000:000000 100644 0000000 3d93859 A\u0000app/i/page.tsx\u0000:000000 100644 0000000 814f4a4 A\u0000becomes-link.txt\u0000:000000 100644 0000000 a1a53b5 A\u0000blank.txt\u0000:000000 100644 0000000 8d44343 A\u0000dashes.sql\u0000:000000 100644 0000000 286c5f5 A\u0000deleted.txt\u0000:000000 100644 0000000 24769dc A\u0000docs/仕様 書.md\u0000:000000 100644 0000000 d348a97 A\u0000edited-before.txt\u0000:000000 100644 0000000 20b5be9 A\u0000image.png\u0000:000000 100644 0000000 4e349b5 A\u0000line-ends.txt\u0000:000000 100644 0000000 1a24852 A\u0000mode.sh\u0000:000000 100644 0000000 bce351e A\u0000no-newline.txt\u0000:000000 100644 0000000 0ff3bbb A\u0000renamed-before.txt\u0000:000000 100644 0000000 4e98031 A\u0000src/app.ts\u0000:000000 100644 0000000 1c99002 A\u0000two-places.txt\u0000:000000 100644 0000000 e1587ff A\u0000windows.txt\u00001\t0\t.gitignore\u00001\t0\t:a \"b\"\t\\\u0001.txt\u00001\t0\tapp/[id]/page.tsx\u00001\t0\tapp/i/page.tsx\u00002\t0\tbecomes-link.txt\u00003\t0\tblank.txt\u00002\t0\tdashes.sql\u00001\t0\tdeleted.txt\u00001\t0\tdocs/仕様 書.md\u000020\t0\tedited-before.txt\u0000-\t-\timage.png\u00002\t0\tline-ends.txt\u00001\t0\tmode.sh\u00002\t0\tno-newline.txt\u000020\t0\trenamed-before.txt\u000032\t0\tsrc/app.ts\u000040\t0\ttwo-places.txt\u00003\t0\twindows.txt\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 4b825dc642cb6eb9a060e54bf8d69288fbee4904 c4cdabffb63e8dc4feb93ffac757e002a4a32893 -- .gitignore :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql deleted.txt docs/仕様 書.md edited-before.txt line-ends.txt mode.sh no-newline.txt renamed-before.txt src/app.ts two-places.txt windows.txt": [
        0,
        "diff --git a/.gitignore b/.gitignore\nnew file mode 100644\nindex 0000000..397b4a7\n--- /dev/null\n+++ b/.gitignore\n@@ -0,0 +1 @@\n+*.log\ndiff --git \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\" \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\nnew file mode 100644\nindex 0000000..1275430\n--- /dev/null\n+++ \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n@@ -0,0 +1 @@\n+same\ndiff --git a/app/[id]/page.tsx b/app/[id]/page.tsx\nnew file mode 100644\nindex 0000000..f522bd4\n--- /dev/null\n+++ b/app/[id]/page.tsx\n@@ -0,0 +1 @@\n+page\ndiff --git a/app/i/page.tsx b/app/i/page.tsx\nnew file mode 100644\nindex 0000000..3d93859\n--- /dev/null\n+++ b/app/i/page.tsx\n@@ -0,0 +1 @@\n+other page\ndiff --git a/becomes-link.txt b/becomes-link.txt\nnew file mode 100644\nindex 0000000..814f4a4\n--- /dev/null\n+++ b/becomes-link.txt\n@@ -0,0 +1,2 @@\n+one\n+two\ndiff --git a/blank.txt b/blank.txt\nnew file mode 100644\nindex 0000000..a1a53b5\n--- /dev/null\n+++ b/blank.txt\n@@ -0,0 +1,3 @@\n+a\n+\n+b\ndiff --git a/dashes.sql b/dashes.sql\nnew file mode 100644\nindex 0000000..8d44343\n--- /dev/null\n+++ b/dashes.sql\n@@ -0,0 +1,2 @@\n+-- a comment\n+select 1\ndiff --git a/deleted.txt b/deleted.txt\nnew file mode 100644\nindex 0000000..286c5f5\n--- /dev/null\n+++ b/deleted.txt\n@@ -0,0 +1 @@\n+gone\ndiff --git a/docs/仕様 書.md b/docs/仕様 書.md\nnew file mode 100644\nindex 0000000..24769dc\n--- /dev/null\n+++ b/docs/仕様 書.md\t\n@@ -0,0 +1 @@\n+は\ndiff --git a/edited-before.txt b/edited-before.txt\nnew file mode 100644\nindex 0000000..d348a97\n--- /dev/null\n+++ b/edited-before.txt\n@@ -0,0 +1,20 @@\n+101\n+102\n+103\n+104\n+105\n+106\n+107\n+108\n+109\n+110\n+111\n+112\n+113\n+114\n+115\n+116\n+117\n+118\n+119\n+120\ndiff --git a/line-ends.txt b/line-ends.txt\nnew file mode 100644\nindex 0000000..4e349b5\n--- /dev/null\n+++ b/line-ends.txt\n@@ -0,0 +1,2 @@\n+one\r\n+two\r\ndiff --git a/mode.sh b/mode.sh\nnew file mode 100644\nindex 0000000..1a24852\n--- /dev/null\n+++ b/mode.sh\n@@ -0,0 +1 @@\n+#!/bin/sh\ndiff --git a/no-newline.txt b/no-newline.txt\nnew file mode 100644\nindex 0000000..bce351e\n--- /dev/null\n+++ b/no-newline.txt\n@@ -0,0 +1,2 @@\n+same\n+old\n\\ No newline at end of file\ndiff --git a/renamed-before.txt b/renamed-before.txt\nnew file mode 100644\nindex 0000000..0ff3bbb\n--- /dev/null\n+++ b/renamed-before.txt\n@@ -0,0 +1,20 @@\n+1\n+2\n+3\n+4\n+5\n+6\n+7\n+8\n+9\n+10\n+11\n+12\n+13\n+14\n+15\n+16\n+17\n+18\n+19\n+20\ndiff --git a/src/app.ts b/src/app.ts\nnew file mode 100644\nindex 0000000..4e98031\n--- /dev/null\n+++ b/src/app.ts\n@@ -0,0 +1,32 @@\n+function main() {\n+1\n+2\n+3\n+4\n+5\n+6\n+7\n+8\n+9\n+10\n+11\n+12\n+13\n+14\n+15\n+16\n+17\n+18\n+19\n+20\n+21\n+22\n+23\n+24\n+25\n+26\n+27\n+28\n+29\n+30\n+}\ndiff --git a/two-places.txt b/two-places.txt\nnew file mode 100644\nindex 0000000..1c99002\n--- /dev/null\n+++ b/two-places.txt\n@@ -0,0 +1,40 @@\n+1\n+2\n+3\n+4\n+5\n+6\n+7\n+8\n+9\n+10\n+11\n+12\n+13\n+14\n+15\n+16\n+17\n+18\n+19\n+20\n+21\n+22\n+23\n+24\n+25\n+26\n+27\n+28\n+29\n+30\n+31\n+32\n+33\n+34\n+35\n+36\n+37\n+38\n+39\n+40\ndiff --git a/windows.txt b/windows.txt\nnew file mode 100644\nindex 0000000..e1587ff\n--- /dev/null\n+++ b/windows.txt\n@@ -0,0 +1,3 @@\n+one\r\n+two\r\n+three\r\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  c4cdabffb63e8dc4feb93ffac757e002a4a32893 -- .gitignore :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql deleted.txt docs/仕様 書.md edited-before.txt line-ends.txt mode.sh no-newline.txt renamed-before.txt src/app.ts two-places.txt windows.txt": [
        0,
        "c4cdabffb63e8dc4feb93ffac757e002a4a32893:.gitignore\u00001\nc4cdabffb63e8dc4feb93ffac757e002a4a32893::a \"b\"\t\\\u0001.txt\u00001\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:app/[id]/page.tsx\u00001\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:app/i/page.tsx\u00001\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:becomes-link.txt\u00002\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:blank.txt\u00003\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:dashes.sql\u00002\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:deleted.txt\u00001\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:docs/仕様 書.md\u00001\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:edited-before.txt\u000020\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:line-ends.txt\u00002\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:mode.sh\u00001\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:no-newline.txt\u00002\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:renamed-before.txt\u000020\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:src/app.ts\u000032\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:two-places.txt\u000040\nc4cdabffb63e8dc4feb93ffac757e002a4a32893:windows.txt\u00003\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --no-walk=unsorted --format=%H%n%P%n%h %s 0123456789012345678901234567890123456789 HEAD --": [
        0,
        "f55d01de35fcc9121076543675b39bbd19b2b238\n7c90efb6d6cd385589c90ab1a98969c440feb48f\nf55d01d nothing\n",
        ""
      ],
      "/repo> git show --no-color --no-textconv 5e74178581eaf737720c6c4b6ce0aabe1bf178ee:src/app.ts": [
        0,
        "function main() {\n1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n13\n14\n15\n16\n17\n18\n19\ntwenty\n21\n22\n23\n24\n25\n26\n27\n28\n29\n30\n}\n",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "a shallow clone": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "fbddbd1\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --no-walk=unsorted --format=%H%n%P%n%h %s HEAD --": [
        0,
        "fbddbd1f73389cd2c2b99cddbfc541f54f94673e\n\nfbddbd1 one file\n",
        ""
      ],
      "/repo> git cat-file commit fbddbd1f73389cd2c2b99cddbfc541f54f94673e": [
        0,
        "tree f795ae8b2995c663319269ff288fa87a8da7d95b\nparent 413e23f9354effadc8a5e527158c2f17f6ab60f1\nauthor a <a@a> 1798761600 +0000\ncommitter a <a@a> 1798761600 +0000\n\none file\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet 413e23f9354effadc8a5e527158c2f17f6ab60f1^{tree}": [
        1,
        "",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "a shallow clone, with the parent fetched on its own": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "fbddbd1\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --no-walk=unsorted --format=%H%n%P%n%h %s HEAD --": [
        0,
        "fbddbd1f73389cd2c2b99cddbfc541f54f94673e\n\nfbddbd1 one file\n",
        ""
      ],
      "/repo> git cat-file commit fbddbd1f73389cd2c2b99cddbfc541f54f94673e": [
        0,
        "tree f795ae8b2995c663319269ff288fa87a8da7d95b\nparent 413e23f9354effadc8a5e527158c2f17f6ab60f1\nauthor a <a@a> 1798761600 +0000\ncommitter a <a@a> 1798761600 +0000\n\none file\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet 413e23f9354effadc8a5e527158c2f17f6ab60f1^{tree}": [
        0,
        "1c390da50031d78a5ad24f47056e9504ada9001c\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 413e23f9354effadc8a5e527158c2f17f6ab60f1 fbddbd1f73389cd2c2b99cddbfc541f54f94673e --": [
        0,
        ":000000 100644 0000000 3e75765 A\u0000new.ts\u00001\t0\tnew.ts\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 413e23f9354effadc8a5e527158c2f17f6ab60f1 fbddbd1f73389cd2c2b99cddbfc541f54f94673e -- new.ts": [
        0,
        "diff --git a/new.ts b/new.ts\nnew file mode 100644\nindex 0000000..3e75765\n--- /dev/null\n+++ b/new.ts\n@@ -0,0 +1 @@\n+new\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  fbddbd1f73389cd2c2b99cddbfc541f54f94673e -- new.ts": [
        0,
        "fbddbd1f73389cd2c2b99cddbfc541f54f94673e:new.ts\u00001\n",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "conflict": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "feature\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "c1dea5d\n",
        ""
      ],
      "/repo> git for-each-ref --format=%(refname) %(symref) refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/main refs/heads/master": [
        0,
        "refs/heads/main \n",
        ""
      ],
      "/repo> git merge-base HEAD refs/heads/main": [
        0,
        "2726c3dd91944acd39ac7f6c6702f5773e5dee27\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 2726c3dd91944acd39ac7f6c6702f5773e5dee27 --": [
        0,
        ":100644 100644 de98044 0000000 M\u0000both.txt\u0000:100644 100644 422c2b7 0000000 M\u0000removed-here.txt\u00005\t1\tboth.txt\u00001\t1\tremoved-here.txt\u0000",
        ""
      ],
      "/repo> git ls-files --unmerged -z": [
        0,
        "100644 de980441c3ab03a8c07dda1ad27b8a11f39deb1e 1\tboth.txt\u0000100644 119241e3beed5aa7536873b105dd27fd3485e566 2\tboth.txt\u0000100644 61bead5ad7a848ba7aeebab7410cde04a67a4ff7 3\tboth.txt\u0000100644 422c2b7ab3b3c668038da977e4e93a5fc623169c 1\tremoved-here.txt\u0000100644 6670a6874dfd39d3724f7d880926d90f3a80c8c3 3\tremoved-here.txt\u0000",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 2726c3dd91944acd39ac7f6c6702f5773e5dee27 -- both.txt removed-here.txt": [
        0,
        "diff --git a/both.txt b/both.txt\nindex de98044..a432659 100644\n--- a/both.txt\n+++ b/both.txt\n@@ -1,3 +1,7 @@\n a\n-b\n+<<<<<<< HEAD\n+here\n+=======\n+there\n+>>>>>>> main\n c\ndiff --git a/removed-here.txt b/removed-here.txt\nindex 422c2b7..6670a68 100644\n--- a/removed-here.txt\n+++ b/removed-here.txt\n@@ -1,2 +1,2 @@\n a\n-b\n+b2\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- both.txt removed-here.txt": [
        0,
        "both.txt\u00007\nremoved-here.txt\u00002\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":000000 100644 0000000 0000000 U\u0000both.txt\u0000:100644 100644 119241e 0000000 M\u0000both.txt\u0000:000000 100644 0000000 0000000 U\u0000removed-here.txt\u00000\t0\tboth.txt\u00004\t0\tboth.txt\u00000\t0\tremoved-here.txt\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --ours -- both.txt": [
        0,
        "* Unmerged path both.txt\ndiff --git a/both.txt b/both.txt\nindex 119241e..a432659 100644\n--- a/both.txt\n+++ b/both.txt\n@@ -1,3 +1,7 @@\n a\n+<<<<<<< HEAD\n here\n+=======\n+there\n+>>>>>>> main\n c\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- both.txt": [
        0,
        "both.txt\u00007\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --cached --": [
        0,
        ":100644 000000 119241e 0000000 U\u0000both.txt\u0000:000000 000000 0000000 0000000 U\u0000removed-here.txt\u00000\t0\tboth.txt\u00000\t0\tremoved-here.txt\u0000",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "no commit yet": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        1,
        "",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        "",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "new.ts\u0000",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --untracked --count -z -I -e  -- new.ts": [
        0,
        "new.ts\u00001\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --cached --": [
        0,
        ":000000 100644 0000000 19d9cc8 A\u0000staged.ts\u00001\t0\tstaged.ts\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- staged.ts": [
        0,
        "diff --git a/staged.ts b/staged.ts\nnew file mode 100644\nindex 0000000..19d9cc8\n--- /dev/null\n+++ b/staged.ts\n@@ -0,0 +1 @@\n+staged\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --cached --count -z -I -e  -- staged.ts": [
        0,
        "staged.ts\u00001\n",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --no-walk=unsorted --format=%H%n%P%n%h %s HEAD --": [
        0,
        "",
        ""
      ],
      "/repo> git log --no-show-signature --no-color --encoding=UTF-8 --ignore-missing --max-count=50 --format=%H %h %s HEAD --": [
        0,
        "",
        ""
      ]
    },
    "folders": {
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "new.ts",
          "kind": "file",
          "size": 4,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "staged.ts",
          "kind": "file",
          "size": 7,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {
      "/repo/new.ts": "new\n"
    }
  },
  "bases": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "feature\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "0a17576\n",
        ""
      ],
      "/repo> git for-each-ref --format=%(refname) %(symref) refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/main refs/heads/master": [
        0,
        "refs/heads/main \n",
        ""
      ],
      "/repo> git merge-base HEAD refs/heads/main": [
        0,
        "627bb14685c2c3ca51ccc4adcaa079b2344ea13a\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 627bb14685c2c3ca51ccc4adcaa079b2344ea13a --": [
        0,
        ":100644 100644 7898192 422c2b7 M\u0000a.ts\u00001\t0\ta.ts\u0000",
        ""
      ],
      "/repo> git ls-files --unmerged -z": [
        0,
        "",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 627bb14685c2c3ca51ccc4adcaa079b2344ea13a -- a.ts": [
        0,
        "diff --git a/a.ts b/a.ts\nindex 7898192..422c2b7 100644\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n a\n+b\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- a.ts": [
        0,
        "a.ts\u00002\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ],
      "/repo> git for-each-ref --format=%(refname) %(symref) refs/heads/feature refs/remotes/feature refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/main refs/heads/master": [
        0,
        "refs/heads/feature \nrefs/heads/main \n",
        ""
      ],
      "/repo> git merge-base HEAD refs/heads/feature": [
        0,
        "0a17576f3b7ea2f1493f3b220b50a82754599b91\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 0a17576f3b7ea2f1493f3b220b50a82754599b91 --": [
        0,
        "",
        ""
      ],
      "/repo> git for-each-ref --format=%(refname) %(symref) refs/heads/gone refs/remotes/gone refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/main refs/heads/master": [
        0,
        "refs/heads/main \n",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "only main": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "627bb14\n",
        ""
      ],
      "/repo> git for-each-ref --format=%(refname) %(symref) refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/master": [
        0,
        "",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":100644 100644 7898192 0000000 M\u0000a.ts\u00001\t0\ta.ts\u0000",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --ours -- a.ts": [
        0,
        "diff --git a/a.ts b/a.ts\nindex 7898192..422c2b7 100644\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n a\n+b\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- a.ts": [
        0,
        "a.ts\u00002\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "detached": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        1,
        "",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "627bb14\n",
        ""
      ],
      "/repo> git for-each-ref --format=%(refname) %(symref) refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/main refs/heads/master": [
        0,
        "refs/heads/main \nrefs/remotes/origin/master \n",
        ""
      ],
      "/repo> git merge-base HEAD refs/remotes/origin/master": [
        0,
        "627bb14685c2c3ca51ccc4adcaa079b2344ea13a\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 627bb14685c2c3ca51ccc4adcaa079b2344ea13a --": [
        0,
        ":100644 100644 7898192 0000000 M\u0000a.ts\u00001\t0\ta.ts\u0000",
        ""
      ],
      "/repo> git ls-files --unmerged -z": [
        0,
        "",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 627bb14685c2c3ca51ccc4adcaa079b2344ea13a -- a.ts": [
        0,
        "diff --git a/a.ts b/a.ts\nindex 7898192..422c2b7 100644\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n a\n+b\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- a.ts": [
        0,
        "a.ts\u00002\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "two histories": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "pages\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "4527dfa\n",
        ""
      ],
      "/repo> git for-each-ref --format=%(refname) %(symref) refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/main refs/heads/master": [
        0,
        "refs/heads/main \n",
        ""
      ],
      "/repo> git merge-base HEAD refs/heads/main": [
        1,
        "",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":100644 100644 7898192 0000000 M\u0000a.ts\u00001\t0\ta.ts\u0000",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --ours -- a.ts": [
        0,
        "diff --git a/a.ts b/a.ts\nindex 7898192..422c2b7 100644\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n a\n+b\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- a.ts": [
        0,
        "a.ts\u00002\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "taken out of the index": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "feature\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "627bb14\n",
        ""
      ],
      "/repo> git for-each-ref --format=%(refname) %(symref) refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/main refs/heads/master": [
        0,
        "refs/heads/main \n",
        ""
      ],
      "/repo> git merge-base HEAD refs/heads/main": [
        0,
        "627bb14685c2c3ca51ccc4adcaa079b2344ea13a\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 627bb14685c2c3ca51ccc4adcaa079b2344ea13a --": [
        0,
        ":100644 000000 7898192 0000000 D\u0000a.ts\u00000\t1\ta.ts\u0000",
        ""
      ],
      "/repo> git ls-files --unmerged -z": [
        0,
        "",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "a.ts\u0000",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --untracked --count -z -I -e  -- a.ts": [
        0,
        "a.ts\u00001\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ]
    },
    "folders": {
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "a.ts",
          "kind": "file",
          "size": 2,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {
      "/repo/a.ts": "a\n"
    }
  },
  "a page that moved and a new one like it": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "aa4590a\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --cached --": [
        0,
        ":100644 000000 09e16f3 0000000 D\u0000app/about/page.tsx\u0000:000000 100644 0000000 6b834ff A\u0000app/profile/page.tsx\u0000:100644 100644 1285713 e925b75 R096\u0000app/settings/page.tsx\u0000app/settings/SettingsPage.tsx\u00000\t1\tapp/about/page.tsx\u000042\t0\tapp/profile/page.tsx\u00001\t1\t\u0000app/settings/page.tsx\u0000app/settings/SettingsPage.tsx\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- app/profile/page.tsx app/settings/page.tsx app/settings/SettingsPage.tsx": [
        0,
        "diff --git a/app/settings/page.tsx b/app/profile/page.tsx\nsimilarity index 76%\nrename from app/settings/page.tsx\nrename to app/profile/page.tsx\nindex 1285713..6b834ff 100644\n--- a/app/settings/page.tsx\n+++ b/app/profile/page.tsx\n@@ -8,16 +8,16 @@ export default function Page() {\n   line 7\n   line 8\n   line 9\n-  line 10\n-  line 11\n-  line 12\n-  line 13\n-  line 14\n-  line 15\n-  line 16\n-  line 17\n-  line 18\n-  line 19\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n   line 20\n   line 21\n   line 22\ndiff --git a/app/settings/SettingsPage.tsx b/app/settings/SettingsPage.tsx\nnew file mode 100644\nindex 0000000..e925b75\n--- /dev/null\n+++ b/app/settings/SettingsPage.tsx\n@@ -0,0 +1,42 @@\n+export default function Page() {\n+  line 1\n+  line 2\n+  line 3\n+  line 4\n+  line 5\n+  line 6\n+  line seven\n+  line 8\n+  line 9\n+  line 10\n+  line 11\n+  line 12\n+  line 13\n+  line 14\n+  line 15\n+  line 16\n+  line 17\n+  line 18\n+  line 19\n+  line 20\n+  line 21\n+  line 22\n+  line 23\n+  line 24\n+  line 25\n+  line 26\n+  line 27\n+  line 28\n+  line 29\n+  line 30\n+  line 31\n+  line 32\n+  line 33\n+  line 34\n+  line 35\n+  line 36\n+  line 37\n+  line 38\n+  line 39\n+  line 40\n+}\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --cached --count -z -I -e  -- app/profile/page.tsx app/settings/SettingsPage.tsx": [
        0,
        "app/profile/page.tsx\u000042\napp/settings/SettingsPage.tsx\u000042\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- app/profile/page.tsx": [
        0,
        "diff --git a/app/profile/page.tsx b/app/profile/page.tsx\nnew file mode 100644\nindex 0000000..6b834ff\n--- /dev/null\n+++ b/app/profile/page.tsx\n@@ -0,0 +1,42 @@\n+export default function Page() {\n+  line 1\n+  line 2\n+  line 3\n+  line 4\n+  line 5\n+  line 6\n+  line 7\n+  line 8\n+  line 9\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  line 20\n+  line 21\n+  line 22\n+  line 23\n+  line 24\n+  line 25\n+  line 26\n+  line 27\n+  line 28\n+  line 29\n+  line 30\n+  line 31\n+  line 32\n+  line 33\n+  line 34\n+  line 35\n+  line 36\n+  line 37\n+  line 38\n+  line 39\n+  line 40\n+}\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- app/settings/page.tsx app/settings/SettingsPage.tsx": [
        0,
        "diff --git a/app/settings/page.tsx b/app/settings/SettingsPage.tsx\nsimilarity index 96%\nrename from app/settings/page.tsx\nrename to app/settings/SettingsPage.tsx\nindex 1285713..e925b75 100644\n--- a/app/settings/page.tsx\n+++ b/app/settings/SettingsPage.tsx\n@@ -5,7 +5,7 @@ export default function Page() {\n   line 4\n   line 5\n   line 6\n-  line 7\n+  line seven\n   line 8\n   line 9\n   line 10\n",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "a submodule with edits nobody committed": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "917d1c0\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":160000 160000 af5f7c8 af5f7c8 M\u0000library\u00000\t0\tlibrary\u0000",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "a name like a place in the index": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "af3fb3c\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --cached --": [
        0,
        ":100644 100644 e8823e1 39dc28f M\u00001:notes.txt\u00001\t1\t1:notes.txt\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- 1:notes.txt": [
        0,
        "diff --git a/1:notes.txt b/1:notes.txt\nindex e8823e1..39dc28f 100644\n--- a/1:notes.txt\n+++ b/1:notes.txt\n@@ -17,7 +17,7 @@\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --cached --count -z -I -e  -- 1:notes.txt": [
        0,
        "1:notes.txt\u000030\n",
        ""
      ],
      "/repo> git show --no-color --no-textconv :0:1:notes.txt": [
        0,
        "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n13\n14\n15\n16\n17\n18\n19\ntwenty\n21\n22\n23\n24\n25\n26\n27\n28\n29\n30\n",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "no repository": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        128,
        "",
        "fatal: not a git repository (or any of the parent directories): .git\n"
      ]
    },
    "folders": {},
    "files": {}
  },
  "a turn": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs ls-files --modified --others --exclude-standard --deduplicate -z": [
        0,
        "ignored-later.txt\u0000large-untouched.bin\u0000large.bin\u0000locked.txt\u0000nested/\u0000untracked.txt\u0000dirtier.txt\u0000dirty.txt\u0000",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null update-index --force-remove -- large-untouched.bin large.bin nested": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.safecrlf=false -c core.compression=0 -c core.bigFileThreshold=1 add --all --sparse --ignore-errors -- . :(exclude,literal)large-untouched.bin :(exclude,literal)large.bin :(exclude,literal)nested": [
        1,
        "",
        "error: open(\"locked.txt\"): Permission denied\nerror: unable to index file 'locked.txt'\n"
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null write-tree --missing-ok": [
        0,
        "46fe6bcee2274308011497d3292ae6617a3e3324\n",
        ""
      ]
    },
    "folders": {
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "committed.txt",
          "kind": "file",
          "size": 4,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "deleted.txt",
          "kind": "file",
          "size": 5,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "dirtier.txt",
          "kind": "file",
          "size": 9,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "dirty.txt",
          "kind": "file",
          "size": 9,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "edited.txt",
          "kind": "file",
          "size": 81,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "grown.txt",
          "kind": "file",
          "size": 6,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "ignored-later.txt",
          "kind": "file",
          "size": 7,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "large-untouched.bin",
          "kind": "file",
          "size": 5242880,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "large.bin",
          "kind": "file",
          "size": 5242880,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "locked.txt",
          "kind": "file",
          "size": 7,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "nested",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "renamed-before.txt",
          "kind": "file",
          "size": 51,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "untracked.txt",
          "kind": "file",
          "size": 7,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {},
    "stats": {
      "/repo/nested/": {
        "kind": "dir",
        "size": 0,
        "mtimeMs": 0,
        "isLink": false
      }
    }
  },
  "a turn, ended": {
    "runs": {
      "/repo> git -c lfs.storage=/record/lfs ls-files --modified --others --exclude-standard --deduplicate -z": [
        0,
        ".gitignore\u0000large.bin\u0000locked.txt\u0000nested/\u0000new folder/cloned/\u0000new folder/設定.ts\u0000renamed.txt\u0000committed.txt\u0000deleted.txt\u0000dirtier.txt\u0000edited.txt\u0000grown.txt\u0000renamed-before.txt\u0000",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null update-index --force-remove -- large.bin grown.txt large-untouched.bin nested new folder/cloned": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.safecrlf=false -c core.compression=0 -c core.bigFileThreshold=1 add --all --sparse --ignore-errors -- . :(exclude,literal)large.bin :(exclude,literal)grown.txt :(exclude,literal)large-untouched.bin :(exclude,literal)nested :(exclude,literal)new folder/cloned": [
        1,
        "",
        "The following paths are ignored by one of your .gitignore files:\nlarge-untouched.bin\nhint: Use -f if you really want to add them.\nhint: Disable this message with \"git config set --global advice.addIgnoredFile false\"\nerror: open(\"locked.txt\"): Permission denied\nerror: unable to index file 'locked.txt'\n"
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null write-tree --missing-ok": [
        0,
        "fa72b0864cd8d897b4f04bc25f25db5366452c5a\n",
        ""
      ],
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "2218f9b\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 46fe6bcee2274308011497d3292ae6617a3e3324 fa72b0864cd8d897b4f04bc25f25db5366452c5a --": [
        0,
        ":000000 100644 0000000 63457fc A\u0000.gitignore\u0000:100644 100644 5626abf 814f4a4 M\u0000committed.txt\u0000:100644 000000 286c5f5 0000000 D\u0000deleted.txt\u0000:100644 100644 68fc337 8f86ecb M\u0000dirtier.txt\u0000:100644 100644 e8823e1 39dc28f M\u0000edited.txt\u0000:100644 000000 ac79041 0000000 D\u0000grown.txt\u0000:000000 100644 0000000 3e75765 A\u0000new folder/設定.ts\u0000:100644 100644 0ff3bbb 0ff3bbb R100\u0000renamed-before.txt\u0000renamed.txt\u00002\t0\t.gitignore\u00001\t0\tcommitted.txt\u00000\t1\tdeleted.txt\u00001\t0\tdirtier.txt\u00001\t1\tedited.txt\u00000\t1\tgrown.txt\u00001\t0\tnew folder/設定.ts\u00000\t0\t\u0000renamed-before.txt\u0000renamed.txt\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 46fe6bcee2274308011497d3292ae6617a3e3324 fa72b0864cd8d897b4f04bc25f25db5366452c5a -- .gitignore committed.txt dirtier.txt edited.txt new folder/設定.ts": [
        0,
        "diff --git a/.gitignore b/.gitignore\nnew file mode 100644\nindex 0000000..63457fc\n--- /dev/null\n+++ b/.gitignore\n@@ -0,0 +1,2 @@\n+ignored-later.txt\n+large-untouched.bin\ndiff --git a/committed.txt b/committed.txt\nindex 5626abf..814f4a4 100644\n--- a/committed.txt\n+++ b/committed.txt\n@@ -1 +1,2 @@\n one\n+two\ndiff --git a/dirtier.txt b/dirtier.txt\nindex 68fc337..8f86ecb 100644\n--- a/dirtier.txt\n+++ b/dirtier.txt\n@@ -1,2 +1,3 @@\n a\n before\n+in the turn\ndiff --git a/edited.txt b/edited.txt\nindex e8823e1..39dc28f 100644\n--- a/edited.txt\n+++ b/edited.txt\n@@ -17,7 +17,7 @@\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\ndiff --git a/new folder/設定.ts b/new folder/設定.ts\nnew file mode 100644\nindex 0000000..3e75765\n--- /dev/null\n+++ b/new folder/設定.ts\t\n@@ -0,0 +1 @@\n+new\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  fa72b0864cd8d897b4f04bc25f25db5366452c5a -- .gitignore committed.txt dirtier.txt edited.txt new folder/設定.ts": [
        0,
        "fa72b0864cd8d897b4f04bc25f25db5366452c5a:.gitignore\u00002\nfa72b0864cd8d897b4f04bc25f25db5366452c5a:committed.txt\u00002\nfa72b0864cd8d897b4f04bc25f25db5366452c5a:dirtier.txt\u00003\nfa72b0864cd8d897b4f04bc25f25db5366452c5a:edited.txt\u000030\nfa72b0864cd8d897b4f04bc25f25db5366452c5a:new folder/設定.ts\u00001\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ]
    },
    "folders": {
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": ".gitignore",
          "kind": "file",
          "size": 38,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "committed.txt",
          "kind": "file",
          "size": 8,
          "mtimeMs": 1,
          "isLink": false
        },
        {
          "name": "dirtier.txt",
          "kind": "file",
          "size": 21,
          "mtimeMs": 1,
          "isLink": false
        },
        {
          "name": "dirty.txt",
          "kind": "file",
          "size": 9,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "edited.txt",
          "kind": "file",
          "size": 85,
          "mtimeMs": 1,
          "isLink": false
        },
        {
          "name": "grown.txt",
          "kind": "file",
          "size": 5242880,
          "mtimeMs": 1,
          "isLink": false
        },
        {
          "name": "ignored-later.txt",
          "kind": "file",
          "size": 7,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "large-untouched.bin",
          "kind": "file",
          "size": 5242880,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "large.bin",
          "kind": "file",
          "size": 5242881,
          "mtimeMs": 1,
          "isLink": false
        },
        {
          "name": "locked.txt",
          "kind": "file",
          "size": 7,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "nested",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "new folder",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "renamed.txt",
          "kind": "file",
          "size": 51,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "untracked.txt",
          "kind": "file",
          "size": 7,
          "mtimeMs": 0,
          "isLink": false
        }
      ],
      "/repo/new folder/": [
        {
          "name": "cloned",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "設定.ts",
          "kind": "file",
          "size": 4,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {},
    "stats": {
      "/repo/nested/": {
        "kind": "dir",
        "size": 0,
        "mtimeMs": 0,
        "isLink": false
      },
      "/repo/new folder/cloned/": {
        "kind": "dir",
        "size": 0,
        "mtimeMs": 0,
        "isLink": false
      }
    }
  },
  "a turn that saved a file aside": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs ls-files --modified --others --exclude-standard --deduplicate -z": [
        0,
        "dump.bin\u0000",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null update-index --force-remove -- dump.bin": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.safecrlf=false -c core.compression=0 -c core.bigFileThreshold=1 add --all --sparse --ignore-errors -- . :(exclude,literal)dump.bin": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null write-tree --missing-ok": [
        0,
        "ecf0f3621abd04dde5a0f08df7fd7f76ed41c78f\n",
        ""
      ]
    },
    "folders": {
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "app.log",
          "kind": "file",
          "size": 141,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "dump.bin",
          "kind": "file",
          "size": 5242880,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "moved-before.txt",
          "kind": "file",
          "size": 200,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "plain.txt",
          "kind": "file",
          "size": 200,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "small.txt",
          "kind": "file",
          "size": 200,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {}
  },
  "a turn that saved a file aside, ended": {
    "runs": {
      "/repo> git -c lfs.storage=/record/lfs ls-files --modified --others --exclude-standard --deduplicate -z": [
        0,
        "app.old.log\u0000constructor\u0000dump.bin\u0000moved.txt\u0000app.log\u0000moved-before.txt\u0000plain.txt\u0000small.txt\u0000",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null update-index --force-remove -- app.log": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.safecrlf=false -c core.compression=0 -c core.bigFileThreshold=1 add --all --sparse --ignore-errors -- . :(exclude,literal)app.log": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null write-tree --missing-ok": [
        0,
        "b7eec27e4c4395d32eb638eb2b543813806d7ba2\n",
        ""
      ],
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "a20e2d3\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z ecf0f3621abd04dde5a0f08df7fd7f76ed41c78f b7eec27e4c4395d32eb638eb2b543813806d7ba2 --": [
        0,
        ":100644 100644 96cc558 96cc558 R100\u0000app.log\u0000app.old.log\u0000:100644 100644 f82efea f82efea R100\u0000plain.txt\u0000constructor\u0000:100644 100644 89e4a41 89e4a41 R100\u0000small.txt\u0000dump.bin\u0000:100644 100644 0ded58f 0ded58f R100\u0000moved-before.txt\u0000moved.txt\u00000\t0\t\u0000app.log\u0000app.old.log\u00000\t0\t\u0000plain.txt\u0000constructor\u00000\t0\t\u0000small.txt\u0000dump.bin\u00000\t0\t\u0000moved-before.txt\u0000moved.txt\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --no-renames --raw --numstat -z ecf0f3621abd04dde5a0f08df7fd7f76ed41c78f b7eec27e4c4395d32eb638eb2b543813806d7ba2 --": [
        0,
        ":100644 000000 96cc558 0000000 D\u0000app.log\u0000:000000 100644 0000000 96cc558 A\u0000app.old.log\u0000:000000 100644 0000000 f82efea A\u0000constructor\u0000:000000 100644 0000000 89e4a41 A\u0000dump.bin\u0000:100644 000000 0ded58f 0000000 D\u0000moved-before.txt\u0000:000000 100644 0000000 0ded58f A\u0000moved.txt\u0000:100644 000000 f82efea 0000000 D\u0000plain.txt\u0000:100644 000000 89e4a41 0000000 D\u0000small.txt\u00000\t50\tapp.log\u000050\t0\tapp.old.log\u000050\t0\tconstructor\u000050\t0\tdump.bin\u00000\t50\tmoved-before.txt\u000050\t0\tmoved.txt\u00000\t50\tplain.txt\u00000\t50\tsmall.txt\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 ecf0f3621abd04dde5a0f08df7fd7f76ed41c78f b7eec27e4c4395d32eb638eb2b543813806d7ba2 -- app.old.log": [
        0,
        "diff --git a/app.old.log b/app.old.log\nnew file mode 100644\nindex 0000000..96cc558\n--- /dev/null\n+++ b/app.old.log\n@@ -0,0 +1,50 @@\n+1\n+2\n+3\n+4\n+5\n+6\n+7\n+8\n+9\n+10\n+11\n+12\n+13\n+14\n+15\n+16\n+17\n+18\n+19\n+20\n+21\n+22\n+23\n+24\n+25\n+26\n+27\n+28\n+29\n+30\n+31\n+32\n+33\n+34\n+35\n+36\n+37\n+38\n+39\n+40\n+41\n+42\n+43\n+44\n+45\n+46\n+47\n+48\n+49\n+50\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  b7eec27e4c4395d32eb638eb2b543813806d7ba2 -- app.old.log": [
        0,
        "b7eec27e4c4395d32eb638eb2b543813806d7ba2:app.old.log\u000050\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ]
    },
    "folders": {
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "app.log",
          "kind": "file",
          "size": 5242880,
          "mtimeMs": 1,
          "isLink": false
        },
        {
          "name": "app.old.log",
          "kind": "file",
          "size": 141,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "constructor",
          "kind": "file",
          "size": 200,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "dump.bin",
          "kind": "file",
          "size": 200,
          "mtimeMs": 1,
          "isLink": false
        },
        {
          "name": "moved.txt",
          "kind": "file",
          "size": 200,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {}
  },
  "a turn that changed nothing": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs ls-files --modified --others --exclude-standard --deduplicate -z": [
        0,
        "a.ts\u0000",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.safecrlf=false -c core.compression=0 -c core.bigFileThreshold=1 add --all --sparse --ignore-errors -- .": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null write-tree --missing-ok": [
        0,
        "a4a30be367084bad0613b8fef486c48fe39f84d6\n",
        ""
      ]
    },
    "folders": {
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "a.ts",
          "kind": "file",
          "size": 4,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {}
  },
  "a turn that changed nothing, ended": {
    "runs": {
      "/repo> git -c lfs.storage=/record/lfs ls-files --modified --others --exclude-standard --deduplicate -z": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null write-tree --missing-ok": [
        0,
        "a4a30be367084bad0613b8fef486c48fe39f84d6\n",
        ""
      ],
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "627bb14\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z a4a30be367084bad0613b8fef486c48fe39f84d6 a4a30be367084bad0613b8fef486c48fe39f84d6 --": [
        0,
        "",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "a turn before the first commit": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        1,
        "",
        "cp: /repo/.git/index: No such file or directory\n"
      ],
      "/repo> git -c lfs.storage=/record/lfs ls-files --modified --others --exclude-standard --deduplicate -z": [
        0,
        "a.ts\u0000",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.safecrlf=false -c core.compression=0 -c core.bigFileThreshold=1 add --all --sparse --ignore-errors -- .": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null write-tree --missing-ok": [
        0,
        "fa7e4766c476d1b99e22d60e48dbedd6e824c60b\n",
        ""
      ]
    },
    "folders": {
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "a.ts",
          "kind": "file",
          "size": 2,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {}
  },
  "a turn before the first commit, ended": {
    "runs": {
      "/repo> git -c lfs.storage=/record/lfs ls-files --modified --others --exclude-standard --deduplicate -z": [
        0,
        "b.ts\u0000",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.safecrlf=false -c core.compression=0 -c core.bigFileThreshold=1 add --all --sparse --ignore-errors -- .": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null write-tree --missing-ok": [
        0,
        "e45f60a2f62cd9abe24d8b80abd6b1cf9c5ec368\n",
        ""
      ],
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        1,
        "",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z fa7e4766c476d1b99e22d60e48dbedd6e824c60b e45f60a2f62cd9abe24d8b80abd6b1cf9c5ec368 --": [
        0,
        ":000000 100644 0000000 6178079 A\u0000b.ts\u00001\t0\tb.ts\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 fa7e4766c476d1b99e22d60e48dbedd6e824c60b e45f60a2f62cd9abe24d8b80abd6b1cf9c5ec368 -- b.ts": [
        0,
        "diff --git a/b.ts b/b.ts\nnew file mode 100644\nindex 0000000..6178079\n--- /dev/null\n+++ b/b.ts\n@@ -0,0 +1 @@\n+b\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  e45f60a2f62cd9abe24d8b80abd6b1cf9c5ec368 -- b.ts": [
        0,
        "e45f60a2f62cd9abe24d8b80abd6b1cf9c5ec368:b.ts\u00001\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ]
    },
    "folders": {
      "/repo/": [
        {
          "name": ".git",
          "kind": "dir",
          "size": 0,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "a.ts",
          "kind": "file",
          "size": 2,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "b.ts",
          "kind": "file",
          "size": 2,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {}
  },
  "a turn, own settings": {
    "runs": {
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git rev-parse --path-format=absolute --git-path index --git-path objects": [
        0,
        "/repo/.git/index\n/repo/.git/objects\n",
        ""
      ],
      "/repo> mktemp -d": [
        0,
        "/record\n",
        ""
      ],
      "/repo> cp -p /repo/.git/index /record/index": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs ls-files --modified --others --exclude-standard --deduplicate -z": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null write-tree --missing-ok": [
        0,
        "728f652b240f342ac2c9fee9706bd27f0a57abd0\n",
        ""
      ]
    },
    "folders": {},
    "files": {}
  },
  "a turn, own settings, ended": {
    "runs": {
      "/repo> git -c lfs.storage=/record/lfs ls-files --modified --others --exclude-standard --deduplicate -z": [
        0,
        "outside/new.ts\u0000inside/a.ts\u0000",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.safecrlf=false -c core.compression=0 -c core.bigFileThreshold=1 add --all --sparse --ignore-errors -- .": [
        0,
        "",
        ""
      ],
      "/repo> git -c lfs.storage=/record/lfs -c core.splitIndex=false -c core.hooksPath=/dev/null write-tree --missing-ok": [
        0,
        "5f4f5132966e520d601865b85a05ffe81cf1e2ea\n",
        ""
      ],
      "/repo> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
        ""
      ],
      "/repo> git symbolic-ref --quiet --short HEAD": [
        0,
        "main\n",
        ""
      ],
      "/repo> git rev-parse --verify --quiet --short HEAD": [
        0,
        "b9372ff\n",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 728f652b240f342ac2c9fee9706bd27f0a57abd0 5f4f5132966e520d601865b85a05ffe81cf1e2ea --": [
        0,
        ":100644 100644 7898192 8f291bc M\u0000inside/a.ts\u0000:000000 100644 0000000 06d10a5 A\u0000outside/new.ts\u00001\t0\tinside/a.ts\u00001\t0\toutside/new.ts\u0000",
        ""
      ],
      "/repo> git -c core.splitIndex=false -c core.hooksPath=/dev/null -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 728f652b240f342ac2c9fee9706bd27f0a57abd0 5f4f5132966e520d601865b85a05ffe81cf1e2ea -- inside/a.ts outside/new.ts": [
        0,
        "diff --git a/inside/a.ts b/inside/a.ts\nindex 7898192..8f291bc 100644\n--- a/inside/a.ts\n+++ b/inside/a.ts\n@@ -1 +1,2 @@\n a\n+both\ndiff --git a/outside/new.ts b/outside/new.ts\nnew file mode 100644\nindex 0000000..06d10a5\n--- /dev/null\n+++ b/outside/new.ts\n@@ -0,0 +1 @@\n+outside\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  5f4f5132966e520d601865b85a05ffe81cf1e2ea -- inside/a.ts outside/new.ts": [
        0,
        "5f4f5132966e520d601865b85a05ffe81cf1e2ea:inside/a.ts\u00002\n5f4f5132966e520d601865b85a05ffe81cf1e2ea:outside/new.ts\u00001\n",
        ""
      ],
      "/repo> rm -rf /record": [
        0,
        "",
        ""
      ]
    },
    "folders": {
      "/repo/outside/": [
        {
          "name": "new.ts",
          "kind": "file",
          "size": 8,
          "mtimeMs": 0,
          "isLink": false
        }
      ],
      "/repo/inside/": [
        {
          "name": "a.ts",
          "kind": "file",
          "size": 8,
          "mtimeMs": 0,
          "isLink": false
        },
        {
          "name": "new.ts",
          "kind": "file",
          "size": 4,
          "mtimeMs": 0,
          "isLink": false
        }
      ]
    },
    "files": {}
  }
} satisfies Record<string, unknown>
