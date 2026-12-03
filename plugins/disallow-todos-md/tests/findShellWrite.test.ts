import { describe, expect, test } from 'claude-code/testing'

import { findShellWrite } from '../hooks/utils/findShellWrite'

// Each test gives one command line (or a few spellings of one form) and reads which protected file it would
// write: the path as the command spelled it, or undefined when nothing protected is written.

describe('a redirection onto TODOS.md or TODO.md', () => {
  test('refuses > and >> onto TODOS.md', () => {
    // Arrange
    const commands = ['echo "- [ ] retry the upload" > TODOS.md', 'echo "- [ ] retry the upload" >> TODOS.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md'])
  })

  test('refuses >|, &>, &>>, 2> and <> onto TODOS.md', () => {
    // Arrange
    const commands = [
      'echo x >| TODOS.md',
      'echo x &> TODOS.md',
      'echo x &>> TODOS.md',
      'make 2> TODOS.md',
      'exec 3<> TODOS.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a redirection written without a space around the operator', () => {
    // Arrange
    const commands = ['echo x>TODOS.md', 'echo x >TODOS.md', 'echo x 2>>TODOS.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a quoted path and a ./-prefixed path, and names the path as the command spelled it', () => {
    // Arrange
    const commands = [
      'echo x > "TODOS.md"',
      "echo x >> 'TODOS.md'",
      'echo x > ./TODOS.md',
      'echo x > "./TODOS.md"',
      'echo x >> "$PWD/TODOS.md"',
      'echo x > ~/work/app/TODO.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', './TODOS.md', './TODOS.md', '$PWD/TODOS.md', '~/work/app/TODO.md'])
  })

  test('refuses the name in any directory and in any letter case', () => {
    // Arrange
    const commands = [
      'echo x > /repo/docs/todos.md',
      'echo x > docs/Todo.MD',
      'echo x > TODO.md',
      'echo x > ../../ToDoS.Md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['/repo/docs/todos.md', 'docs/Todo.MD', 'TODO.md', '../../ToDoS.Md'])
  })

  test('refuses a name spelled with quotes or an escape inside it', () => {
    // Arrange
    const commands = ["echo x > TO''DOS.md", 'echo x > T\\ODOS.md', "echo x > $'TODOS.md'", 'echo x > TO"DO"S.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a heredoc written into TODOS.md', () => {
    // Arrange
    const commands = [
      "cat > TODOS.md <<'EOF'\n- [ ] retry the upload\nEOF",
      'cat <<EOF >> TODOS.md\n- [ ] retry the upload\nEOF',
      'cat >> TODOS.md <<-EOF\n\t- [ ] retry the upload\n\tEOF',
      'cat > TODOS.md << "EOF"\n- [ ] retry the upload\nEOF',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a heredoc piped into tee on TODOS.md', () => {
    // Arrange
    const command = 'cat <<EOF | tee -a TODOS.md\n- [ ] retry the upload\nEOF'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses a here-string written into TODOS.md', () => {
    // Arrange
    const command = "cat <<< '- [ ] retry the upload' >> TODOS.md"

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses the colon that truncates a file', () => {
    // Arrange
    const command = ': > TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses a redirection that comes after other commands of the line', () => {
    // Arrange
    const commands = [
      'cd repo && echo x >> TODOS.md',
      'echo a; echo b >> TODOS.md; echo c',
      'false || echo x >> TODOS.md',
      'sleep 1 & echo x >> TODOS.md',
      'echo a\necho x >> TODOS.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a redirection inside a subshell, a group, an if and a loop', () => {
    // Arrange
    const commands = [
      '(echo x >> TODOS.md)',
      '{ echo x; } >> TODOS.md',
      'if true; then echo x >> TODOS.md; fi',
      'for item in a b; do echo $item >> TODOS.md; done',
      'while read line; do echo "$line" >> TODOS.md; done < in.txt',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a redirection after a line continuation', () => {
    // Arrange
    const command = 'echo x \\\n  >> TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })
})

describe('tee, sponge, touch, truncate, dd, curl and wget', () => {
  test('refuses tee onto TODOS.md, appending or not', () => {
    // Arrange
    const commands = ['echo x | tee TODOS.md', 'echo x | tee -a TODOS.md', 'echo x | tee -- TODOS.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses tee when TODOS.md is one of several files', () => {
    // Arrange
    const command = 'echo x | tee -a build.log ./TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('./TODOS.md')
  })

  test('refuses sponge onto TODOS.md', () => {
    // Arrange
    const command = 'sort TODOS.md | uniq | sponge TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses touch on TODOS.md and on TODO.md', () => {
    // Arrange
    const commands = ['touch TODOS.md', 'touch -a ./TODO.md', 'touch -r ref.md TODOS.md', 'touch docs/todos.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', './TODO.md', 'TODOS.md', 'docs/todos.md'])
  })

  test('lets touch use TODOS.md as the reference time of another file', () => {
    // Arrange
    const command = 'touch -r TODOS.md other.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })

  test('refuses truncate on TODOS.md', () => {
    // Arrange
    const command = 'truncate -s 0 TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses dd that writes TODOS.md, and lets dd read it', () => {
    // Arrange
    const commands = ['dd if=/dev/zero of=TODOS.md count=0', 'dd if=TODOS.md of=copy.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', undefined])
  })

  test('refuses curl and wget that save a download as TODOS.md', () => {
    // Arrange
    const commands = [
      'curl -o TODOS.md https://example.test/a',
      'curl --output TODOS.md https://example.test/a',
      'curl --output=TODOS.md https://example.test/a',
      'curl -sSLo TODOS.md https://example.test/a',
      'curl -oTODOS.md https://example.test/a',
      'wget -O TODOS.md https://example.test/a',
      'wget --output-document=docs/todo.md https://example.test/a',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'docs/todo.md',
    ])
  })

  test('lets curl download a URL that is named TODOS.md into another file', () => {
    // Arrange
    const commands = ['curl -sS https://example.test/TODOS.md -o notes.md', 'curl -sS https://example.test/TODOS.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([undefined, undefined])
  })
})

describe('cp, mv, ln, install and git mv', () => {
  test('refuses cp, mv and ln that create TODOS.md', () => {
    // Arrange
    const commands = ['cp notes.md TODOS.md', 'cp -f notes.md ./TODOS.md', 'mv notes.md TODOS.md', 'ln -s notes.md TODOS.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', './TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses mv and cp onto a name in another directory and in another letter case', () => {
    // Arrange
    const commands = ['mv -f notes.md docs/todos.md', 'cp notes.md /repo/Todo.MD']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['docs/todos.md', '/repo/Todo.MD'])
  })

  test('refuses install onto TODOS.md', () => {
    // Arrange
    const command = 'install -m 644 notes.md TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('lets install -d make a directory named TODOS.md', () => {
    // Arrange
    const command = 'install -d docs/TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })

  test('refuses a copy or a move into a directory that keeps the name TODOS.md', () => {
    // Arrange
    const commands = [
      'cp /tmp/TODOS.md .',
      'cp /tmp/TODOS.md ./',
      'cp -t docs /tmp/TODOS.md',
      'cp --target-directory=docs /tmp/TODOS.md',
      'mv TODOS.md docs/',
      'cp a.md TODOS.md b.md docs/',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['/tmp/TODOS.md', '/tmp/TODOS.md', '/tmp/TODOS.md', '/tmp/TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses ln that links a TODOS.md into the working directory', () => {
    // Arrange
    const command = 'ln -s ../TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('../TODOS.md')
  })

  test('lets a file be moved away from the name TODOS.md', () => {
    // Arrange
    const commands = ['mv TODOS.md old-todos.md', 'mv TODOS.md docs/backlog.md', 'mv -f ./TODOS.md TODOS.md.bak']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined])
  })

  test('lets TODOS.md be copied to another name, or to a backup folder under another name', () => {
    // Arrange
    const commands = ['cp TODOS.md TODOS.md.bak', 'cp TODOS.md /tmp/todos-backup.md', 'cp -p TODOS.md MY_TODOS.md.bak']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined])
  })

  test('lets a symlink point at TODOS.md', () => {
    // Arrange
    const command = 'ln -s TODOS.md latest.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })

  test('lets cp take several sources into a directory that is spelled TODOS.md', () => {
    // Arrange
    const command = 'cp a.md b.md TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })

  test('refuses git mv onto TODOS.md, also after git global flags', () => {
    // Arrange
    const commands = ['git mv notes.md TODOS.md', 'git -C repo mv notes.md TODOS.md', 'git mv -f notes.md docs/TODO.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'docs/TODO.md'])
  })

  test('lets git mv move TODOS.md away from the name', () => {
    // Arrange
    const commands = ['git mv TODOS.md BACKLOG.md', 'git mv TODOS.md docs/backlog.md', 'git -C repo mv TODOS.md BACKLOG.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined])
  })
})

describe('an in-place editor', () => {
  test('refuses sed -i on TODOS.md in each spelling of the flag', () => {
    // Arrange
    const commands = [
      "sed -i 's/a/b/' TODOS.md",
      "sed -i '' 's/a/b/' TODOS.md",
      "sed -i.bak 's/a/b/' TODOS.md",
      "sed -ni '1d' TODOS.md",
      "sed -E -i 's/a/b/' TODOS.md",
      "sed --in-place 's/a/b/' TODOS.md",
      "sed --in-place=.bak 's/a/b/' TODOS.md",
      "sed -i -e 's/a/b/' -e 's/c/d/' TODOS.md",
      "gsed -i 's/a/b/' TODOS.md",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
    ])
  })

  test('refuses perl -i and perl -pi on TODOS.md in each spelling of the flag', () => {
    // Arrange
    const commands = [
      "perl -pi -e 's/a/b/' TODOS.md",
      "perl -i -pe 's/a/b/' TODOS.md",
      "perl -i.bak -pe 's/a/b/' TODOS.md",
      "perl -pi.bak -e 's/a/b/' TODOS.md",
      "perl -0pi -e 's/a/b/' TODOS.md",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses ruby -i and awk -i inplace on TODOS.md', () => {
    // Arrange
    const commands = [
      'ruby -i -pe \'sub(/a/, "b")\' TODOS.md',
      "awk -i inplace '{ print }' TODOS.md",
      "gawk -i inplace '{ print }' TODOS.md",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('lets sed and perl read TODOS.md without the in-place flag', () => {
    // Arrange
    const commands = [
      "sed -n '1,5p' TODOS.md",
      "sed 's/a/b/' TODOS.md",
      "sed -e 's/i/x/' TODOS.md",
      "sed -n -e '/TODO/p' TODOS.md",
      "perl -ne 'print' TODOS.md",
      "perl -Mstrict -e 'print 1' TODOS.md",
      "awk '{ print $1 }' TODOS.md",
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('lets sed -i rewrite a file that has another name', () => {
    // Arrange
    const commands = ["sed -i 's/a/b/' notes.md", "sed -i.bak 's/TODOS.md/BACKLOG.md/' README.md"]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([undefined, undefined])
  })

  test('lets sed print to a backup whose name only starts with TODOS.md', () => {
    // Arrange
    const command = "sed -n '1,5p' TODOS.md > TODOS.md.bak"

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })
})

describe('an interpreter one-liner or script on standard input', () => {
  test('refuses python -c that opens TODOS.md for writing', () => {
    // Arrange
    const commands = [
      `python3 -c "open('TODOS.md', 'a').write('- [ ] retry the upload')"`,
      `python3 -c "open('TODOS.md','w').write('x')"`,
      `python -c "open('./TODOS.md', mode='a').write('x')"`,
      `python3 -c "from pathlib import Path; Path('TODOS.md').write_text('x')"`,
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', './TODOS.md', 'TODOS.md'])
  })

  test('refuses a python script on standard input that writes TODOS.md', () => {
    // Arrange
    const commands = [
      "python3 - <<'PY'\nwith open('TODOS.md', 'a') as handle:\n    handle.write('- [ ] x')\nPY",
      'python3 <<EOF\nopen("TODOS.md", "w").write("x")\nEOF',
      "python3 - <<'PY'\nfrom pathlib import Path\npath = Path('docs/TODO.md')\npath.write_text('x')\nPY",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'docs/TODO.md'])
  })

  test('refuses node, deno and bun one-liners that write TODOS.md', () => {
    // Arrange
    const commands = [
      `node -e "require('fs').appendFileSync('TODOS.md', 'x')"`,
      `node -e "const fs = require('fs'); fs.writeFileSync('./TODOS.md', 'x')"`,
      `node -e "const file = 'TODOS.md'; require('fs').appendFileSync(file, 'x')"`,
      `deno eval "Deno.writeTextFileSync('TODOS.md', 'x')"`,
      `bun -e "await Bun.write('TODOS.md', 'x')"`,
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', './TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses ruby, perl, php and awk one-liners that write TODOS.md', () => {
    // Arrange
    const commands = [
      `ruby -e "File.write('TODOS.md', 'x')"`,
      `ruby -e "File.open('TODOS.md', 'a') { |file| file.puts 'x' }"`,
      `perl -e 'open(my $handle, ">>", "TODOS.md"); print $handle "x"'`,
      `perl -e 'open(HANDLE, ">TODOS.md"); print HANDLE "x"'`,
      `php -r "file_put_contents('TODOS.md', 'x', FILE_APPEND);"`,
      `awk 'BEGIN { print "x" >> "TODOS.md" }'`,
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a script that runs a shell command which redirects into TODOS.md', () => {
    // Arrange
    const command = `python3 -c "import os; os.system('echo x >> TODOS.md')"`

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('lets an interpreter read TODOS.md', () => {
    // Arrange
    const commands = [
      `python3 -c "print(open('TODOS.md').read())"`,
      `python3 -c "open('TODOS.md', 'rb').read()"`,
      `node -e "console.log(require('fs').readFileSync('TODOS.md', 'utf8'))"`,
      `ruby -e "puts File.read('TODOS.md')"`,
      `php -r "echo file_get_contents('TODOS.md');"`,
      "python3 - <<'PY'\nprint(open('TODOS.md').read())\nPY",
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('lets an interpreter move or copy TODOS.md away from the name', () => {
    // Arrange
    const commands = [
      `python3 -c "import os; os.rename('TODOS.md', 'old.md')"`,
      `python3 -c "import shutil; shutil.copy('TODOS.md', 'backup.md')"`,
      `node -e "require('fs').copyFileSync('TODOS.md', 'backup.md')"`,
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined])
  })

  test('lets an interpreter read TODOS.md and write what it read to another file', () => {
    // Arrange
    const commands = [
      `python3 -c "text = open('TODOS.md').read(); open('out.md', 'w').write(text)"`,
      `node -e "require('fs').writeFileSync('out.md', require('fs').readFileSync('TODOS.md'))"`,
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([undefined, undefined])
  })

  test('lets an interpreter run a script file that is given TODOS.md as an argument', () => {
    // Arrange
    const command = 'python3 migrate.py TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })
})

describe('a command run through another command or another shell', () => {
  test('refuses a write behind sudo, env, time, timeout, nohup, command and xargs', () => {
    // Arrange
    const commands = [
      'sudo tee -a TODOS.md',
      'sudo -u root tee -a TODOS.md',
      'env FOO=1 tee TODOS.md',
      'FOO=1 tee TODOS.md',
      'time touch TODOS.md',
      'timeout 5 touch TODOS.md',
      'nohup touch TODOS.md',
      'command touch TODOS.md',
      'xargs touch TODOS.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
    ])
  })

  test('refuses a write that a shell runs with -c', () => {
    // Arrange
    const commands = [
      "bash -c 'echo x >> TODOS.md'",
      'sh -c "echo x >> TODOS.md"',
      "zsh -lc 'echo x >> TODOS.md'",
      "sudo bash -c \"bash -c 'echo x >> TODOS.md'\"",
      "xargs -I{} sh -c 'echo {} >> TODOS.md'",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a write in a script that a shell reads from a heredoc or a here-string', () => {
    // Arrange
    const commands = ['bash <<EOF\necho x >> TODOS.md\nEOF', "bash -s <<'EOF'\ntouch TODOS.md\nEOF", "bash <<< 'touch TODOS.md'"]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a write that eval runs', () => {
    // Arrange
    const command = 'eval "echo x >> TODOS.md"'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses a write inside a command substitution, in double quotes or not', () => {
    // Arrange
    const commands = [
      'echo "$(echo x > TODOS.md)"',
      'echo $(echo x > TODOS.md)',
      'echo `echo x > TODOS.md`',
      'diff <(echo x > TODOS.md) b.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a redirection after an arithmetic expansion', () => {
    // Arrange
    const command = 'echo $((1+2)) > TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses a write that is nested four shells deep', () => {
    // Arrange: each heredoc is the script of the shell that the line before it starts
    const command = ['bash <<L1', 'bash <<L2', 'bash <<L3', 'bash <<L4', 'echo x > TODOS.md', 'L4', 'L3', 'L2', 'L1'].join('\n')

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('passes on a write that is nested five shells deep, which is more than it reads', () => {
    // Arrange
    const command = [
      'bash <<L1',
      'bash <<L2',
      'bash <<L3',
      'bash <<L4',
      'bash <<L5',
      'echo x > TODOS.md',
      'L5',
      'L4',
      'L3',
      'L2',
      'L1',
    ].join('\n')

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })
})

describe('a variable that the command line itself assigned', () => {
  test('refuses a redirection into a variable that holds TODOS.md', () => {
    // Arrange
    const commands = [
      'FILE=TODOS.md; echo x >> "$FILE"',
      'FILE=TODOS.md\necho x >> $FILE',
      'DIR=docs; FILE=$DIR/todo.md; tee -a "$FILE"',
      'FILE="./TODOS.md" && echo x > ${FILE}',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'docs/todo.md', './TODOS.md'])
  })

  test('lets a redirection through when the variable was set somewhere the command line cannot see', () => {
    // Arrange
    const command = 'echo x >> "$FILE"'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })
})

describe('a command that reads, searches, deletes or only mentions TODOS.md', () => {
  test('lets TODOS.md be read and searched', () => {
    // Arrange
    const commands = [
      'cat TODOS.md',
      'cat ./TODOS.md ./TODO.md',
      'grep -n TODO TODOS.md',
      "grep -rn 'TODOS.md' .",
      'rg -n TODOS.md src',
      'head -20 TODOS.md',
      'wc -l TODOS.md',
      'ls -la TODOS.md',
      'test -f TODOS.md && echo yes',
      '[ -f TODOS.md ] && cat TODOS.md',
      'diff TODOS.md old.md',
      'find . -name TODOS.md',
      'git log -p -- TODOS.md',
      'git show HEAD:TODOS.md',
      'git add TODOS.md',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('lets TODOS.md be deleted with rm, unlink, git rm and find -delete', () => {
    // Arrange
    const commands = [
      'rm TODOS.md',
      'rm -f ./TODOS.md ./TODO.md',
      'unlink TODOS.md',
      'git rm TODOS.md',
      'git rm -f TODOS.md',
      'find . -name TODOS.md -delete',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('lets the open items of TODOS.md be filed as issues', () => {
    // Arrange
    const commands = [
      'gh issue create --title "Retry the upload" --body-file TODOS.md',
      'gh issue create --title "Retry the upload" --body "$(cat TODOS.md)"',
      'cat TODOS.md | while read line; do gh issue create --title "$line" --body "from TODOS.md"; done',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined])
  })

  test('lets a redirection write another file when TODOS.md is only read on the same line', () => {
    // Arrange
    const commands = [
      'cat TODOS.md > /dev/null',
      "cat TODOS.md | grep '\\[ \\]' > open-items.txt",
      'grep x TODOS.md 2>/dev/null',
      'grep x TODOS.md 2>&1 | head',
      'sort < TODOS.md > sorted.md',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('lets a command that only has TODOS.md in the text of an argument or a message run', () => {
    // Arrange
    const commands = [
      'git commit -m "Move the TODOS.md items to issues"',
      "git commit -m 'Refuse > TODOS.md and >> TODOS.md'",
      'echo "see TODOS.md" > notes.txt',
      "echo 'cat > TODOS.md' > notes.txt",
      'echo hello # > TODOS.md',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('lets a heredoc that is only data mention a redirection into TODOS.md', () => {
    // Arrange
    const commands = [
      "git commit -m \"$(cat <<'EOF'\nRefuse > TODOS.md\n\nBody: echo x >> TODOS.md\nEOF\n)\"",
      "gh pr create --title t --body-file - <<'EOF'\nDo not run: echo x > TODOS.md\nEOF",
      'cat <<EOF > notes.md\nTODOS.md\necho x > TODOS.md\nEOF',
      "cat > notes.md <<'EOF'\ntouch TODOS.md\nEOF",
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('lets a file whose name only contains the name inside another word be written', () => {
    // Arrange
    const commands = [
      'echo x > MY_TODOS.md.bak',
      'echo x > MY_TODOS.md',
      'echo x > TODOS.md.bak',
      'echo x > TODOS.mdx',
      'echo x > TODO',
      'echo x > TODOS',
      'echo x > TODOS.txt',
      'echo x > .TODOS.md',
      'touch MY_TODOS.md.bak',
      'cp notes.md MY_TODOS.md.bak',
      'echo x > docs/TODOS.md/notes.txt',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('a command line that cannot be read to its end', () => {
  test('lets an empty command, a blank one and a redirection with no target run', () => {
    // Arrange
    const commands = ['', '   ', '\n\n', 'echo x > ']

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('lets a command run whose quote, heredoc or substitution is never closed', () => {
    // Arrange
    const commands = [
      "echo 'unterminated > TODOS.md",
      'echo "unterminated > TODOS.md',
      'cat <<EOF\nnever closed > TODOS.md',
      'echo $(',
      'echo `',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('passes on a command that is longer than it reads', () => {
    // Arrange
    const command = `${'x'.repeat(2_000_001)} > TODOS.md`

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })

  test('reads a command of a million characters in seconds at most, and still finds the write at its end', () => {
    // Arrange
    const command = `${'echo "x" | cat > /dev/null; '.repeat(35_000)}echo x >> TODOS.md`
    const startedAt = Date.now()

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
    // gstack-timing-ok: the time bound is the contract, a reader that is quadratic in the command takes minutes here
    expect(Date.now() - startedAt).toBeLessThan(3000)
  })

  test('does not stall on a script made of a hundred thousand open( calls that ends by naming the file', () => {
    // Arrange: a pattern that backtracks over the whole script from each open( takes minutes on this
    const command = `python3 -c "${'open('.repeat(100_000)} TODOS.md"`
    const startedAt = Date.now()

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
    // gstack-timing-ok: the time bound is the contract, a backtracking pattern takes minutes here
    expect(Date.now() - startedAt).toBeLessThan(3000)
  })
})

describe('a PowerShell command', () => {
  test('refuses > and >> onto TODOS.md, also with a stream number or *', () => {
    // Arrange
    const commands = [
      'Write-Output x > TODOS.md',
      'Write-Output x >> .\\TODOS.md',
      'Write-Output x *> TODOS.md',
      'Write-Output x 2> TODOS.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODOS.md', '.\\TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses Out-File, Set-Content, Add-Content, Tee-Object and Clear-Content on TODOS.md', () => {
    // Arrange
    const commands = [
      "'x' | Out-File TODOS.md",
      "'x' | Out-File -FilePath .\\TODOS.md -Append",
      "'x' | Out-File -FilePath:TODOS.md",
      "Set-Content -Path TODOS.md -Value 'x'",
      "Set-Content TODOS.md 'x'",
      "Add-Content -Path C:\\repo\\todo.md -Value 'x'",
      "ac TODOS.md 'x'",
      "'x' | Tee-Object -FilePath TODOS.md",
      'Clear-Content TODOS.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual([
      'TODOS.md',
      '.\\TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'C:\\repo\\todo.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
    ])
  })

  test('refuses New-Item that creates TODOS.md, by path or by name', () => {
    // Arrange
    const commands = ['New-Item TODOS.md -ItemType File', 'New-Item -Path . -Name TODOS.md -ItemType File', 'ni docs\\TODO.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'docs\\TODO.md'])
  })

  test('refuses Copy-Item, Move-Item and Rename-Item onto TODOS.md', () => {
    // Arrange
    const commands = [
      'Copy-Item notes.md TODOS.md',
      'Move-Item -Path notes.md -Destination TODOS.md',
      'Rename-Item notes.md TODOS.md',
      'cp notes.md TODOS.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('lets Move-Item and Rename-Item move TODOS.md away from the name', () => {
    // Arrange
    const commands = [
      'Rename-Item -Path TODOS.md -NewName BACKLOG.md',
      'Move-Item TODOS.md docs\\backlog.md',
      'Copy-Item TODOS.md TODOS.md.bak',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined])
  })

  test('refuses Invoke-WebRequest that saves its download as TODOS.md', () => {
    // Arrange
    const command = 'Invoke-WebRequest https://example.test/a -OutFile TODOS.md'

    // Act
    const written = findShellWrite(command, 'powershell')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses a .NET call that writes TODOS.md', () => {
    // Arrange
    const commands = [
      "[System.IO.File]::WriteAllText('TODOS.md', 'x')",
      '[IO.File]::AppendAllText("$PWD\\TODOS.md", \'x\')',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODOS.md', '$PWD\\TODOS.md'])
  })

  test('refuses a write through a variable and inside a script block', () => {
    // Arrange
    const commands = [
      "$file = 'TODOS.md'; Add-Content $file 'x'",
      "$file='TODOS.md'\nSet-Content -Path $file -Value 'x'",
      'Get-Content a.md | ForEach-Object { Add-Content TODOS.md $_ }',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a here-string written into TODOS.md and a write that pwsh -Command runs', () => {
    // Arrange
    const commands = ["Set-Content -Path TODOS.md -Value @'\nline\n'@", 'pwsh -Command "Set-Content TODOS.md x"']

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md'])
  })

  test('refuses a pwsh command that a Bash command runs', () => {
    // Arrange
    const command = `pwsh -c "Set-Content TODOS.md x"`

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('lets PowerShell read, search and delete TODOS.md', () => {
    // Arrange
    const commands = [
      'Get-Content TODOS.md',
      'Select-String -Path TODOS.md -Pattern TODO',
      'Remove-Item TODOS.md',
      "[System.IO.File]::ReadAllText('TODOS.md')",
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'powershell') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('lets a cmdlet take TODOS.md as the text to write, or write another file', () => {
    // Arrange
    const commands = [
      'Add-Content -Path notes.txt -Value TODOS.md',
      'Add-Content notes.txt TODOS.md',
      "Set-Content -Path MY_TODOS.md.bak -Value 'x'",
      'iwr https://example.test/TODOS.md -OutFile notes.md',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'powershell') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('lets a quoted string or a comment mention a redirection into TODOS.md', () => {
    // Arrange
    const commands = [
      "git commit -m 'Refuse > TODOS.md'",
      "Write-Host 'echo x > TODOS.md'",
      '# echo x > TODOS.md\nGet-Content TODOS.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined])
  })

  test('does not read a PowerShell cmdlet name as a program in a POSIX shell', () => {
    // Arrange
    const commands = ["Set-Content TODOS.md 'x'", 'sc TODOS.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([undefined, undefined])
  })
})

describe('TODO.md is refused in every form that refuses TODOS.md', () => {
  test('refuses a redirection, a heredoc and a here-string onto TODO.md', () => {
    // Arrange
    const commands = [
      'echo x > TODO.md',
      'echo x >> ./TODO.md',
      'echo x >| TODO.md',
      'echo x &> TODO.md',
      'echo x 2>> "TODO.md"',
      'exec 3<> todo.md',
      ': > docs/TODO.md',
      "cat > TODO.md <<'EOF'\n- [ ] x\nEOF",
      'cat <<EOF >> TODO.md\n- [ ] x\nEOF',
      "cat <<< 'x' >> TODO.md",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual([
      'TODO.md',
      './TODO.md',
      'TODO.md',
      'TODO.md',
      'TODO.md',
      'todo.md',
      'docs/TODO.md',
      'TODO.md',
      'TODO.md',
      'TODO.md',
    ])
  })

  test('refuses tee, sponge, touch, truncate, dd, curl and wget on TODO.md', () => {
    // Arrange
    const commands = [
      'echo x | tee -a TODO.md',
      'sort TODO.md | sponge TODO.md',
      'touch TODO.md',
      'truncate -s 0 TODO.md',
      'dd of=TODO.md if=/dev/null',
      'curl -sSLo TODO.md https://example.test/a',
      'wget -O TODO.md https://example.test/a',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', 'TODO.md'])
  })

  test('refuses cp, mv, ln, install and git mv onto TODO.md, and into a directory under that name', () => {
    // Arrange
    const commands = [
      'cp notes.md TODO.md',
      'mv notes.md TODO.md',
      'ln -s notes.md TODO.md',
      'install -m 644 notes.md TODO.md',
      'git mv notes.md TODO.md',
      'cp /tmp/TODO.md .',
      'mv TODO.md docs/',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', '/tmp/TODO.md', 'TODO.md'])
  })

  test('refuses sed, perl, ruby and awk that rewrite TODO.md in place', () => {
    // Arrange
    const commands = [
      "sed -i 's/a/b/' TODO.md",
      "sed -i '' 's/a/b/' TODO.md",
      "perl -pi -e 's/a/b/' TODO.md",
      "ruby -i -pe 'sub(/a/, \"b\")' TODO.md",
      "awk -i inplace '{ print }' TODO.md",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', 'TODO.md'])
  })

  test('refuses interpreter scripts that open TODO.md for writing', () => {
    // Arrange
    const commands = [
      `python3 -c "open('TODO.md', 'a').write('x')"`,
      `python3 -c "from pathlib import Path; Path('TODO.md').write_text('x')"`,
      "python3 - <<'PY'\nopen('TODO.md', 'w').write('x')\nPY",
      `node -e "require('fs').appendFileSync('TODO.md', 'x')"`,
      `ruby -e "File.write('TODO.md', 'x')"`,
      `perl -e 'open(F, ">>TODO.md")'`,
      `php -r "file_put_contents('TODO.md', 'x');"`,
      `awk 'BEGIN { print "x" > "TODO.md" }'`,
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', 'TODO.md'])
  })

  test('refuses TODO.md behind a wrapper, a shell, a substitution and a variable', () => {
    // Arrange
    const commands = [
      'sudo tee -a TODO.md',
      "bash -c 'echo x >> TODO.md'",
      'eval "echo x >> TODO.md"',
      'echo "$(echo x > TODO.md)"',
      'FILE=TODO.md; echo x >> "$FILE"',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODO.md', 'TODO.md', 'TODO.md', 'TODO.md', 'TODO.md'])
  })

  test('refuses the PowerShell ways to write TODO.md', () => {
    // Arrange
    const commands = [
      'Write-Output x > TODO.md',
      "'x' | Out-File -FilePath TODO.md -Append",
      "Set-Content TODO.md 'x'",
      "Add-Content -Path docs\\TODO.md -Value 'x'",
      'New-Item TODO.md -ItemType File',
      'Copy-Item notes.md TODO.md',
      'Rename-Item notes.md TODO.md',
      "[System.IO.File]::WriteAllText('TODO.md', 'x')",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual([
      'TODO.md',
      'TODO.md',
      'TODO.md',
      'docs\\TODO.md',
      'TODO.md',
      'TODO.md',
      'TODO.md',
      'TODO.md',
    ])
  })

  test('lets TODO.md be read, searched, deleted and moved away from the name', () => {
    // Arrange
    const commands = [
      'cat TODO.md',
      'grep -n TODO TODO.md',
      'sed -n "1,5p" TODO.md',
      'git log -p -- TODO.md',
      'rm TODO.md',
      'git rm TODO.md',
      'mv TODO.md BACKLOG.md',
      'git mv TODO.md docs/backlog.md',
      'cp TODO.md TODO.md.bak',
      'touch -r TODO.md other.md',
      `python3 -c "print(open('TODO.md').read())"`,
      'gh issue create --title x --body-file TODO.md',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})
