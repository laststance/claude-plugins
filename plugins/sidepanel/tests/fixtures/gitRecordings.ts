// Written by recordGit.mjs; run it again instead of editing this

/** What Git and the disk answered: runs as `folder> command` with exit code, output and error output. */
export type Recording = {
  runs: Record<string, [exitCode: number, stdout: string, stderr: string]>
  folders: Record<string, { name: string; kind: string; size: number; mtimeMs: number; isLink: boolean }[]>
  files: Record<string, string>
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 7db4952690f0e6f77f63fe597109949fd5884327 --": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 7db4952690f0e6f77f63fe597109949fd5884327 -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt committed.ts dashes.sql docs/仕様 書.md edited-before.txt edited.txt library line-ends.txt no-newline.txt src/app.ts staged.ts two-places.txt windows.txt": [
        0,
        "diff --git \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\" \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\nindex 1275430..a67a12a 100644\n--- \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n+++ \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n@@ -1 +1,2 @@\n same\n+more\ndiff --git a/app/[id]/page.tsx b/app/[id]/page.tsx\nindex f522bd4..604a2c6 100644\n--- a/app/[id]/page.tsx\n+++ b/app/[id]/page.tsx\n@@ -1 +1,2 @@\n page\n+more\ndiff --git a/app/i/page.tsx b/app/i/page.tsx\nindex 3d93859..ea19cd9 100644\n--- a/app/i/page.tsx\n+++ b/app/i/page.tsx\n@@ -1 +1,2 @@\n other page\n+more\ndiff --git a/becomes-link.txt b/becomes-link.txt\ndeleted file mode 100644\nindex 814f4a4..0000000\n--- a/becomes-link.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\ndiff --git a/becomes-link.txt b/becomes-link.txt\nnew file mode 120000\nindex 0000000..33b030c\n--- /dev/null\n+++ b/becomes-link.txt\n@@ -0,0 +1 @@\n+mode.sh\n\\ No newline at end of file\ndiff --git a/blank.txt b/blank.txt\nindex a1a53b5..bc8fe6d 100644\n--- a/blank.txt\n+++ b/blank.txt\n@@ -1,3 +1,3 @@\n a\n \n-b\n+c\ndiff --git a/committed.ts b/committed.ts\nnew file mode 100644\nindex 0000000..d0fe822\n--- /dev/null\n+++ b/committed.ts\n@@ -0,0 +1 @@\n+committed\ndiff --git a/dashes.sql b/dashes.sql\nindex 8d44343..82198ea 100644\n--- a/dashes.sql\n+++ b/dashes.sql\n@@ -1,2 +1 @@\n--- a comment\n select 1\ndiff --git a/docs/仕様 書.md b/docs/仕様 書.md\nindex 24769dc..9baf4bf 100644\n--- a/docs/仕様 書.md\t\n+++ b/docs/仕様 書.md\t\n@@ -1 +1,2 @@\n は\n+が\ndiff --git a/edited-before.txt b/edited.txt\nsimilarity index 95%\nrename from edited-before.txt\nrename to edited.txt\nindex d348a97..71658b2 100644\n--- a/edited-before.txt\n+++ b/edited.txt\n@@ -7,7 +7,7 @@\n 107\n 108\n 109\n-110\n+ten\n 111\n 112\n 113\ndiff --git a/library b/library\nindex 42e79d1..48e6496 160000\n--- a/library\n+++ b/library\n@@ -1 +1 @@\n-Subproject commit 42e79d167db2fa0dc45ae120637b3cbc717ab926\n+Subproject commit 48e649613fc8364fc1ef88c6d310178de7a5ef74\ndiff --git a/line-ends.txt b/line-ends.txt\nindex 4e349b5..73b5496 100644\n--- a/line-ends.txt\n+++ b/line-ends.txt\n@@ -1,2 +1,2 @@\n-one\r\n+one\n two\r\ndiff --git a/no-newline.txt b/no-newline.txt\nindex bce351e..5fd7405 100644\n--- a/no-newline.txt\n+++ b/no-newline.txt\n@@ -1,2 +1,2 @@\n same\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\ndiff --git a/src/app.ts b/src/app.ts\nindex 4e98031..e6ce98c 100644\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -18,7 +18,7 @@ function main() {\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\ndiff --git a/staged.ts b/staged.ts\nnew file mode 100644\nindex 0000000..19d9cc8\n--- /dev/null\n+++ b/staged.ts\n@@ -0,0 +1 @@\n+staged\ndiff --git a/two-places.txt b/two-places.txt\nindex 1c99002..515da32 100644\n--- a/two-places.txt\n+++ b/two-places.txt\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n@@ -32,7 +32,7 @@\n 32\n 33\n 34\n-35\n+thirty-five\n 36\n 37\n 38\ndiff --git a/windows.txt b/windows.txt\nindex e1587ff..d48bcb7 100644\n--- a/windows.txt\n+++ b/windows.txt\n@@ -1,3 +1,3 @@\n one\r\n-two\r\n+2\r\n three\r\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt committed.ts dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts staged.ts two-places.txt windows.txt": [
        0,
        ":a \"b\"\t\\\u0001.txt\u00002\napp/[id]/page.tsx\u00002\napp/i/page.tsx\u00002\nblank.txt\u00003\ncommitted.ts\u00001\ndashes.sql\u00001\ndocs/仕様 書.md\u00002\nedited.txt\u000020\nline-ends.txt\u00002\nno-newline.txt\u00002\nsrc/app.ts\u000032\nstaged.ts\u00001\ntwo-places.txt\u000040\nwindows.txt\u00003\n",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":100644 100644 1275430 0000000 M\u0000:a \"b\"\t\\\u0001.txt\u0000:100644 100644 f522bd4 0000000 M\u0000app/[id]/page.tsx\u0000:100644 100644 3d93859 0000000 M\u0000app/i/page.tsx\u0000:100644 120000 814f4a4 0000000 T\u0000becomes-link.txt\u0000:100644 100644 a1a53b5 0000000 M\u0000blank.txt\u0000:100644 100644 8d44343 0000000 M\u0000dashes.sql\u0000:100644 000000 286c5f5 0000000 D\u0000deleted.txt\u0000:100644 100644 24769dc 0000000 M\u0000docs/仕様 書.md\u0000:100644 100644 d348a97 0000000 M\u0000edited.txt\u0000:100644 100644 20b5be9 0000000 M\u0000image.png\u0000:160000 160000 42e79d1 0000000 M\u0000library\u0000:100644 100644 4e349b5 0000000 M\u0000line-ends.txt\u0000:100644 100755 1a24852 0000000 M\u0000mode.sh\u0000:100644 100644 bce351e 0000000 M\u0000no-newline.txt\u0000:100644 100644 4e98031 0000000 M\u0000src/app.ts\u0000:100644 100644 1c99002 0000000 M\u0000two-places.txt\u0000:100644 100644 e1587ff 0000000 M\u0000windows.txt\u00001\t0\t:a \"b\"\t\\\u0001.txt\u00001\t0\tapp/[id]/page.tsx\u00001\t0\tapp/i/page.tsx\u00001\t2\tbecomes-link.txt\u00001\t1\tblank.txt\u00000\t1\tdashes.sql\u00000\t1\tdeleted.txt\u00001\t0\tdocs/仕様 書.md\u00001\t1\tedited.txt\u0000-\t-\timage.png\u00001\t1\tlibrary\u00001\t1\tline-ends.txt\u00000\t0\tmode.sh\u00001\t1\tno-newline.txt\u00001\t1\tsrc/app.ts\u00002\t2\ttwo-places.txt\u00001\t1\twindows.txt\u0000",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --ours -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts two-places.txt windows.txt": [
        0,
        "diff --git \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\" \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\nindex 1275430..a67a12a 100644\n--- \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n+++ \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n@@ -1 +1,2 @@\n same\n+more\ndiff --git a/app/[id]/page.tsx b/app/[id]/page.tsx\nindex f522bd4..604a2c6 100644\n--- a/app/[id]/page.tsx\n+++ b/app/[id]/page.tsx\n@@ -1 +1,2 @@\n page\n+more\ndiff --git a/app/i/page.tsx b/app/i/page.tsx\nindex 3d93859..ea19cd9 100644\n--- a/app/i/page.tsx\n+++ b/app/i/page.tsx\n@@ -1 +1,2 @@\n other page\n+more\ndiff --git a/becomes-link.txt b/becomes-link.txt\ndeleted file mode 100644\nindex 814f4a4..0000000\n--- a/becomes-link.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\ndiff --git a/becomes-link.txt b/becomes-link.txt\nnew file mode 120000\nindex 0000000..33b030c\n--- /dev/null\n+++ b/becomes-link.txt\n@@ -0,0 +1 @@\n+mode.sh\n\\ No newline at end of file\ndiff --git a/blank.txt b/blank.txt\nindex a1a53b5..bc8fe6d 100644\n--- a/blank.txt\n+++ b/blank.txt\n@@ -1,3 +1,3 @@\n a\n \n-b\n+c\ndiff --git a/dashes.sql b/dashes.sql\nindex 8d44343..82198ea 100644\n--- a/dashes.sql\n+++ b/dashes.sql\n@@ -1,2 +1 @@\n--- a comment\n select 1\ndiff --git a/docs/仕様 書.md b/docs/仕様 書.md\nindex 24769dc..9baf4bf 100644\n--- a/docs/仕様 書.md\t\n+++ b/docs/仕様 書.md\t\n@@ -1 +1,2 @@\n は\n+が\ndiff --git a/edited.txt b/edited.txt\nindex d348a97..71658b2 100644\n--- a/edited.txt\n+++ b/edited.txt\n@@ -7,7 +7,7 @@\n 107\n 108\n 109\n-110\n+ten\n 111\n 112\n 113\ndiff --git a/library b/library\nindex 42e79d1..48e6496 160000\n--- a/library\n+++ b/library\n@@ -1 +1 @@\n-Subproject commit 42e79d167db2fa0dc45ae120637b3cbc717ab926\n+Subproject commit 48e649613fc8364fc1ef88c6d310178de7a5ef74\ndiff --git a/line-ends.txt b/line-ends.txt\nindex 4e349b5..73b5496 100644\n--- a/line-ends.txt\n+++ b/line-ends.txt\n@@ -1,2 +1,2 @@\n-one\r\n+one\n two\r\ndiff --git a/no-newline.txt b/no-newline.txt\nindex bce351e..5fd7405 100644\n--- a/no-newline.txt\n+++ b/no-newline.txt\n@@ -1,2 +1,2 @@\n same\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\ndiff --git a/src/app.ts b/src/app.ts\nindex 4e98031..e6ce98c 100644\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -18,7 +18,7 @@ function main() {\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\ndiff --git a/two-places.txt b/two-places.txt\nindex 1c99002..515da32 100644\n--- a/two-places.txt\n+++ b/two-places.txt\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n@@ -32,7 +32,7 @@\n 32\n 33\n 34\n-35\n+thirty-five\n 36\n 37\n 38\ndiff --git a/windows.txt b/windows.txt\nindex e1587ff..d48bcb7 100644\n--- a/windows.txt\n+++ b/windows.txt\n@@ -1,3 +1,3 @@\n one\r\n-two\r\n+2\r\n three\r\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts two-places.txt windows.txt": [
        0,
        ":a \"b\"\t\\\u0001.txt\u00002\napp/[id]/page.tsx\u00002\napp/i/page.tsx\u00002\nblank.txt\u00003\ndashes.sql\u00001\ndocs/仕様 書.md\u00002\nedited.txt\u000020\nline-ends.txt\u00002\nno-newline.txt\u00002\nsrc/app.ts\u000032\ntwo-places.txt\u000040\nwindows.txt\u00003\n",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --cached --": [
        0,
        ":100644 100644 d348a97 d348a97 R100\u0000edited-before.txt\u0000edited.txt\u0000:100644 100644 0ff3bbb 0ff3bbb R100\u0000renamed-before.txt\u0000renamed.txt\u0000:000000 100644 0000000 19d9cc8 A\u0000staged.ts\u00000\t0\t\u0000edited-before.txt\u0000edited.txt\u00000\t0\t\u0000renamed-before.txt\u0000renamed.txt\u00001\t0\tstaged.ts\u0000",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- staged.ts": [
        0,
        "diff --git a/staged.ts b/staged.ts\nnew file mode 100644\nindex 0000000..19d9cc8\n--- /dev/null\n+++ b/staged.ts\n@@ -0,0 +1 @@\n+staged\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --cached --count -z -I -e  -- staged.ts": [
        0,
        "staged.ts\u00001\n",
        ""
      ],
      "/repo/src> git rev-parse --show-toplevel": [
        0,
        "/repo\n",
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 7db4952690f0e6f77f63fe597109949fd5884327 --": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 7db4952690f0e6f77f63fe597109949fd5884327 -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt committed.ts dashes.sql docs/仕様 書.md edited-before.txt edited.txt library line-ends.txt no-newline.txt src/app.ts staged.ts two-places.txt windows.txt": [
        0,
        "diff --git \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\" \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\nindex 1275430..a67a12a 100644\n--- \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n+++ \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n@@ -1 +1,2 @@\n same\n+more\ndiff --git a/app/[id]/page.tsx b/app/[id]/page.tsx\nindex f522bd4..604a2c6 100644\n--- a/app/[id]/page.tsx\n+++ b/app/[id]/page.tsx\n@@ -1 +1,2 @@\n page\n+more\ndiff --git a/app/i/page.tsx b/app/i/page.tsx\nindex 3d93859..ea19cd9 100644\n--- a/app/i/page.tsx\n+++ b/app/i/page.tsx\n@@ -1 +1,2 @@\n other page\n+more\ndiff --git a/becomes-link.txt b/becomes-link.txt\ndeleted file mode 100644\nindex 814f4a4..0000000\n--- a/becomes-link.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\ndiff --git a/becomes-link.txt b/becomes-link.txt\nnew file mode 120000\nindex 0000000..33b030c\n--- /dev/null\n+++ b/becomes-link.txt\n@@ -0,0 +1 @@\n+mode.sh\n\\ No newline at end of file\ndiff --git a/blank.txt b/blank.txt\nindex a1a53b5..bc8fe6d 100644\n--- a/blank.txt\n+++ b/blank.txt\n@@ -1,3 +1,3 @@\n a\n\n-b\n+c\ndiff --git a/committed.ts b/committed.ts\nnew file mode 100644\nindex 0000000..d0fe822\n--- /dev/null\n+++ b/committed.ts\n@@ -0,0 +1 @@\n+committed\ndiff --git a/dashes.sql b/dashes.sql\nindex 8d44343..82198ea 100644\n--- a/dashes.sql\n+++ b/dashes.sql\n@@ -1,2 +1 @@\n--- a comment\n select 1\ndiff --git a/docs/仕様 書.md b/docs/仕様 書.md\nindex 24769dc..9baf4bf 100644\n--- a/docs/仕様 書.md\t\n+++ b/docs/仕様 書.md\t\n@@ -1 +1,2 @@\n は\n+が\ndiff --git a/edited-before.txt b/edited.txt\nsimilarity index 95%\nrename from edited-before.txt\nrename to edited.txt\nindex d348a97..71658b2 100644\n--- a/edited-before.txt\n+++ b/edited.txt\n@@ -7,7 +7,7 @@\n 107\n 108\n 109\n-110\n+ten\n 111\n 112\n 113\ndiff --git a/library b/library\nindex 42e79d1..48e6496 160000\n--- a/library\n+++ b/library\n@@ -1 +1 @@\n-Subproject commit 42e79d167db2fa0dc45ae120637b3cbc717ab926\n+Subproject commit 48e649613fc8364fc1ef88c6d310178de7a5ef74\ndiff --git a/line-ends.txt b/line-ends.txt\nindex 4e349b5..73b5496 100644\n--- a/line-ends.txt\n+++ b/line-ends.txt\n@@ -1,2 +1,2 @@\n-one\r\n+one\n two\r\ndiff --git a/no-newline.txt b/no-newline.txt\nindex bce351e..5fd7405 100644\n--- a/no-newline.txt\n+++ b/no-newline.txt\n@@ -1,2 +1,2 @@\n same\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\ndiff --git a/src/app.ts b/src/app.ts\nindex 4e98031..e6ce98c 100644\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -18,7 +18,7 @@ function main() {\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\ndiff --git a/staged.ts b/staged.ts\nnew file mode 100644\nindex 0000000..19d9cc8\n--- /dev/null\n+++ b/staged.ts\n@@ -0,0 +1 @@\n+staged\ndiff --git a/two-places.txt b/two-places.txt\nindex 1c99002..515da32 100644\n--- a/two-places.txt\n+++ b/two-places.txt\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n@@ -32,7 +32,7 @@\n 32\n 33\n 34\n-35\n+thirty-five\n 36\n 37\n 38\ndiff --git a/windows.txt b/windows.txt\nindex e1587ff..d48bcb7 100644\n--- a/windows.txt\n+++ b/windows.txt\n@@ -1,3 +1,3 @@\n one\r\n-two\r\n+2\r\n three\r\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt committed.ts dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts staged.ts two-places.txt windows.txt": [
        0,
        ":a \"b\"\t\\\u0001.txt\u00002\napp/[id]/page.tsx\u00002\napp/i/page.tsx\u00002\nblank.txt\u00003\ncommitted.ts\u00001\ndashes.sql\u00001\ndocs/仕様 書.md\u00002\nedited.txt\u000020\nline-ends.txt\u00002\nno-newline.txt\u00002\nsrc/app.ts\u000032\nstaged.ts\u00001\ntwo-places.txt\u000040\nwindows.txt\u00003\n",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":100644 100644 1275430 0000000 M\u0000:a \"b\"\t\\\u0001.txt\u0000:100644 100644 f522bd4 0000000 M\u0000app/[id]/page.tsx\u0000:100644 100644 3d93859 0000000 M\u0000app/i/page.tsx\u0000:100644 120000 814f4a4 0000000 T\u0000becomes-link.txt\u0000:100644 100644 a1a53b5 0000000 M\u0000blank.txt\u0000:100644 100644 8d44343 0000000 M\u0000dashes.sql\u0000:100644 000000 286c5f5 0000000 D\u0000deleted.txt\u0000:100644 100644 24769dc 0000000 M\u0000docs/仕様 書.md\u0000:100644 100644 d348a97 0000000 M\u0000edited.txt\u0000:100644 100644 20b5be9 0000000 M\u0000image.png\u0000:160000 160000 42e79d1 0000000 M\u0000library\u0000:100644 100644 4e349b5 0000000 M\u0000line-ends.txt\u0000:100644 100755 1a24852 0000000 M\u0000mode.sh\u0000:100644 100644 bce351e 0000000 M\u0000no-newline.txt\u0000:100644 100644 4e98031 0000000 M\u0000src/app.ts\u0000:100644 100644 1c99002 0000000 M\u0000two-places.txt\u0000:100644 100644 e1587ff 0000000 M\u0000windows.txt\u00001\t0\t:a \"b\"\t\\\u0001.txt\u00001\t0\tapp/[id]/page.tsx\u00001\t0\tapp/i/page.tsx\u00001\t2\tbecomes-link.txt\u00001\t1\tblank.txt\u00000\t1\tdashes.sql\u00000\t1\tdeleted.txt\u00001\t0\tdocs/仕様 書.md\u00001\t1\tedited.txt\u0000-\t-\timage.png\u00001\t1\tlibrary\u00001\t1\tline-ends.txt\u00000\t0\tmode.sh\u00001\t1\tno-newline.txt\u00001\t1\tsrc/app.ts\u00002\t2\ttwo-places.txt\u00001\t1\twindows.txt\u0000",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --ours -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts two-places.txt windows.txt": [
        0,
        "diff --git \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\" \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\nindex 1275430..a67a12a 100644\n--- \"a/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n+++ \"b/:a \\\"b\\\"\\t\\\\\\001\\177.txt\"\t\n@@ -1 +1,2 @@\n same\n+more\ndiff --git a/app/[id]/page.tsx b/app/[id]/page.tsx\nindex f522bd4..604a2c6 100644\n--- a/app/[id]/page.tsx\n+++ b/app/[id]/page.tsx\n@@ -1 +1,2 @@\n page\n+more\ndiff --git a/app/i/page.tsx b/app/i/page.tsx\nindex 3d93859..ea19cd9 100644\n--- a/app/i/page.tsx\n+++ b/app/i/page.tsx\n@@ -1 +1,2 @@\n other page\n+more\ndiff --git a/becomes-link.txt b/becomes-link.txt\ndeleted file mode 100644\nindex 814f4a4..0000000\n--- a/becomes-link.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\ndiff --git a/becomes-link.txt b/becomes-link.txt\nnew file mode 120000\nindex 0000000..33b030c\n--- /dev/null\n+++ b/becomes-link.txt\n@@ -0,0 +1 @@\n+mode.sh\n\\ No newline at end of file\ndiff --git a/blank.txt b/blank.txt\nindex a1a53b5..bc8fe6d 100644\n--- a/blank.txt\n+++ b/blank.txt\n@@ -1,3 +1,3 @@\n a\n\n-b\n+c\ndiff --git a/dashes.sql b/dashes.sql\nindex 8d44343..82198ea 100644\n--- a/dashes.sql\n+++ b/dashes.sql\n@@ -1,2 +1 @@\n--- a comment\n select 1\ndiff --git a/docs/仕様 書.md b/docs/仕様 書.md\nindex 24769dc..9baf4bf 100644\n--- a/docs/仕様 書.md\t\n+++ b/docs/仕様 書.md\t\n@@ -1 +1,2 @@\n は\n+が\ndiff --git a/edited.txt b/edited.txt\nindex d348a97..71658b2 100644\n--- a/edited.txt\n+++ b/edited.txt\n@@ -7,7 +7,7 @@\n 107\n 108\n 109\n-110\n+ten\n 111\n 112\n 113\ndiff --git a/library b/library\nindex 42e79d1..48e6496 160000\n--- a/library\n+++ b/library\n@@ -1 +1 @@\n-Subproject commit 42e79d167db2fa0dc45ae120637b3cbc717ab926\n+Subproject commit 48e649613fc8364fc1ef88c6d310178de7a5ef74\ndiff --git a/line-ends.txt b/line-ends.txt\nindex 4e349b5..73b5496 100644\n--- a/line-ends.txt\n+++ b/line-ends.txt\n@@ -1,2 +1,2 @@\n-one\r\n+one\n two\r\ndiff --git a/no-newline.txt b/no-newline.txt\nindex bce351e..5fd7405 100644\n--- a/no-newline.txt\n+++ b/no-newline.txt\n@@ -1,2 +1,2 @@\n same\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\ndiff --git a/src/app.ts b/src/app.ts\nindex 4e98031..e6ce98c 100644\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -18,7 +18,7 @@ function main() {\n 17\n 18\n 19\n-20\n+twenty\n 21\n 22\n 23\ndiff --git a/two-places.txt b/two-places.txt\nindex 1c99002..515da32 100644\n--- a/two-places.txt\n+++ b/two-places.txt\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n@@ -32,7 +32,7 @@\n 32\n 33\n 34\n-35\n+thirty-five\n 36\n 37\n 38\ndiff --git a/windows.txt b/windows.txt\nindex e1587ff..d48bcb7 100644\n--- a/windows.txt\n+++ b/windows.txt\n@@ -1,3 +1,3 @@\n one\r\n-two\r\n+2\r\n three\r\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- :a \"b\"\t\\\u0001.txt app/[id]/page.tsx app/i/page.tsx becomes-link.txt blank.txt dashes.sql docs/仕様 書.md edited.txt library line-ends.txt no-newline.txt src/app.ts two-places.txt windows.txt": [
        0,
        ":a \"b\"\t\\\u0001.txt\u00002\napp/[id]/page.tsx\u00002\napp/i/page.tsx\u00002\nblank.txt\u00003\ndashes.sql\u00001\ndocs/仕様 書.md\u00002\nedited.txt\u000020\nline-ends.txt\u00002\nno-newline.txt\u00002\nsrc/app.ts\u000032\ntwo-places.txt\u000040\nwindows.txt\u00003\n",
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 2726c3dd91944acd39ac7f6c6702f5773e5dee27 --": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 2726c3dd91944acd39ac7f6c6702f5773e5dee27 -- both.txt removed-here.txt": [
        0,
        "diff --git a/both.txt b/both.txt\nindex de98044..a432659 100644\n--- a/both.txt\n+++ b/both.txt\n@@ -1,3 +1,7 @@\n a\n-b\n+<<<<<<< HEAD\n+here\n+=======\n+there\n+>>>>>>> main\n c\ndiff --git a/removed-here.txt b/removed-here.txt\nindex 422c2b7..6670a68 100644\n--- a/removed-here.txt\n+++ b/removed-here.txt\n@@ -1,2 +1,2 @@\n a\n-b\n+b2\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- both.txt removed-here.txt": [
        0,
        "both.txt\u00007\nremoved-here.txt\u00002\n",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":000000 100644 0000000 0000000 U\u0000both.txt\u0000:100644 100644 119241e 0000000 M\u0000both.txt\u0000:000000 100644 0000000 0000000 U\u0000removed-here.txt\u00000\t0\tboth.txt\u00004\t0\tboth.txt\u00000\t0\tremoved-here.txt\u0000",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --ours -- both.txt": [
        0,
        "* Unmerged path both.txt\ndiff --git a/both.txt b/both.txt\nindex 119241e..a432659 100644\n--- a/both.txt\n+++ b/both.txt\n@@ -1,3 +1,7 @@\n a\n+<<<<<<< HEAD\n here\n+=======\n+there\n+>>>>>>> main\n c\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- both.txt": [
        0,
        "both.txt\u00007\n",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --cached --": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --cached --": [
        0,
        ":000000 100644 0000000 19d9cc8 A\u0000staged.ts\u00001\t0\tstaged.ts\u0000",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- staged.ts": [
        0,
        "diff --git a/staged.ts b/staged.ts\nnew file mode 100644\nindex 0000000..19d9cc8\n--- /dev/null\n+++ b/staged.ts\n@@ -0,0 +1 @@\n+staged\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --cached --count -z -I -e  -- staged.ts": [
        0,
        "staged.ts\u00001\n",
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 627bb14685c2c3ca51ccc4adcaa079b2344ea13a --": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 627bb14685c2c3ca51ccc4adcaa079b2344ea13a -- a.ts": [
        0,
        "diff --git a/a.ts b/a.ts\nindex 7898192..422c2b7 100644\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n a\n+b\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- a.ts": [
        0,
        "a.ts\u00002\n",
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 0a17576f3b7ea2f1493f3b220b50a82754599b91 --": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":100644 100644 7898192 0000000 M\u0000a.ts\u00001\t0\ta.ts\u0000",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --ours -- a.ts": [
        0,
        "diff --git a/a.ts b/a.ts\nindex 7898192..422c2b7 100644\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n a\n+b\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- a.ts": [
        0,
        "a.ts\u00002\n",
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 627bb14685c2c3ca51ccc4adcaa079b2344ea13a --": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 627bb14685c2c3ca51ccc4adcaa079b2344ea13a -- a.ts": [
        0,
        "diff --git a/a.ts b/a.ts\nindex 7898192..422c2b7 100644\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n a\n+b\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- a.ts": [
        0,
        "a.ts\u00002\n",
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":100644 100644 7898192 0000000 M\u0000a.ts\u00001\t0\ta.ts\u0000",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
        0,
        "",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --ours -- a.ts": [
        0,
        "diff --git a/a.ts b/a.ts\nindex 7898192..422c2b7 100644\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n a\n+b\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --count -z -I -e  -- a.ts": [
        0,
        "a.ts\u00002\n",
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z 627bb14685c2c3ca51ccc4adcaa079b2344ea13a --": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --cached --": [
        0,
        ":100644 000000 09e16f3 0000000 D\u0000app/about/page.tsx\u0000:000000 100644 0000000 6b834ff A\u0000app/profile/page.tsx\u0000:100644 100644 1285713 e925b75 R096\u0000app/settings/page.tsx\u0000app/settings/SettingsPage.tsx\u00000\t1\tapp/about/page.tsx\u000042\t0\tapp/profile/page.tsx\u00001\t1\t\u0000app/settings/page.tsx\u0000app/settings/SettingsPage.tsx\u0000",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- app/profile/page.tsx app/settings/page.tsx app/settings/SettingsPage.tsx": [
        0,
        "diff --git a/app/settings/page.tsx b/app/profile/page.tsx\nsimilarity index 76%\nrename from app/settings/page.tsx\nrename to app/profile/page.tsx\nindex 1285713..6b834ff 100644\n--- a/app/settings/page.tsx\n+++ b/app/profile/page.tsx\n@@ -8,16 +8,16 @@ export default function Page() {\n   line 7\n   line 8\n   line 9\n-  line 10\n-  line 11\n-  line 12\n-  line 13\n-  line 14\n-  line 15\n-  line 16\n-  line 17\n-  line 18\n-  line 19\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n   line 20\n   line 21\n   line 22\ndiff --git a/app/settings/SettingsPage.tsx b/app/settings/SettingsPage.tsx\nnew file mode 100644\nindex 0000000..e925b75\n--- /dev/null\n+++ b/app/settings/SettingsPage.tsx\n@@ -0,0 +1,42 @@\n+export default function Page() {\n+  line 1\n+  line 2\n+  line 3\n+  line 4\n+  line 5\n+  line 6\n+  line seven\n+  line 8\n+  line 9\n+  line 10\n+  line 11\n+  line 12\n+  line 13\n+  line 14\n+  line 15\n+  line 16\n+  line 17\n+  line 18\n+  line 19\n+  line 20\n+  line 21\n+  line 22\n+  line 23\n+  line 24\n+  line 25\n+  line 26\n+  line 27\n+  line 28\n+  line 29\n+  line 30\n+  line 31\n+  line 32\n+  line 33\n+  line 34\n+  line 35\n+  line 36\n+  line 37\n+  line 38\n+  line 39\n+  line 40\n+}\n",
        ""
      ],
      "/repo> git grep --no-color --no-recurse-submodules --cached --count -z -I -e  -- app/profile/page.tsx app/settings/SettingsPage.tsx": [
        0,
        "app/profile/page.tsx\u000042\napp/settings/SettingsPage.tsx\u000042\n",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- app/profile/page.tsx": [
        0,
        "diff --git a/app/profile/page.tsx b/app/profile/page.tsx\nnew file mode 100644\nindex 0000000..6b834ff\n--- /dev/null\n+++ b/app/profile/page.tsx\n@@ -0,0 +1,42 @@\n+export default function Page() {\n+  line 1\n+  line 2\n+  line 3\n+  line 4\n+  line 5\n+  line 6\n+  line 7\n+  line 8\n+  line 9\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  profile\n+  line 20\n+  line 21\n+  line 22\n+  line 23\n+  line 24\n+  line 25\n+  line 26\n+  line 27\n+  line 28\n+  line 29\n+  line 30\n+  line 31\n+  line 32\n+  line 33\n+  line 34\n+  line 35\n+  line 36\n+  line 37\n+  line 38\n+  line 39\n+  line 40\n+}\n",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- app/settings/page.tsx app/settings/SettingsPage.tsx": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --ours --": [
        0,
        ":160000 160000 af5f7c8 af5f7c8 M\u0000library\u00000\t0\tlibrary\u0000",
        ""
      ],
      "/repo> git ls-files --others --exclude-standard -z": [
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
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --raw --numstat -z --cached --": [
        0,
        ":100644 100644 e8823e1 39dc28f M\u00001:notes.txt\u00001\t1\t1:notes.txt\u0000",
        ""
      ],
      "/repo> git -c core.quotePath=false -c diff.autoRefreshIndex=true diff --no-color --no-ext-diff --no-textconv --no-relative --src-prefix=a/ --dst-prefix=b/ --submodule=short -M --patch -U3 --inter-hunk-context=0 --cached -- 1:notes.txt": [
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
  }
} satisfies Record<string, unknown>
