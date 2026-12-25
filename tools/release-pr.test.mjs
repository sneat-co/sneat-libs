import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('./release-pr.sh', import.meta.url));

const pushed = '0123456789abcdef0123456789abcdef01234567';

// Runs the script with a `gh` that answers as GitHub did.
function run(t, args, { answer, exit }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'release-pr-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'answer'), answer);
  writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\necho "$*" >> "${dir}/calls"\ncat "${dir}/answer" >&2\nexit ${exit}\n`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  writeFileSync(path.join(dir, 'git'), `#!/bin/sh\n[ "$*" = "ls-remote origin refs/heads/release/sneat-libs-1.2.3-9" ] || exit 1\nprintf '%s\\t%s\\n' ${pushed} "$3"\n`);
  chmodSync(path.join(dir, 'git'), 0o755);
  const result = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_TOKEN: 'x', GITHUB_REPOSITORY: 'sneat-co/sneat-libs' },
  });
  return { status: result.status, output: result.stdout + result.stderr, calls: readFileSync(path.join(dir, 'calls'), 'utf8') };
}

test('preflight passes when only the empty comparison is refused', (t) => {
  const { status, output, calls } = run(t, ['preflight'], {
    answer: '{"message":"Validation Failed","errors":[{"message":"No commits between main and main"}],"status":"422"}',
    exit: 1,
  });
  assert.equal(status, 0, output);
  assert.match(calls, /head=main/);
  assert.match(calls, /base=main/);
});

for (const answer of [
  '{"message":"Resource not accessible by personal access token","status":"403"}',
  '{"message":"Resource not accessible by integration","status":"403"}',
  'GitHub Actions is not permitted to create or approve pull requests.',
  '{"message":"Server Error","status":"502"}',
  '{"message":"No commits found","status":"422"}',
  '',
]) {
  test(`preflight fails on: ${answer || 'no answer'}`, (t) => {
    const { status, output } = run(t, ['preflight'], { answer, exit: 1 });
    assert.equal(status, 1);
    assert.match(output, /Could not confirm that this token can open the release pull request, so nothing was generated or pushed/);
  });
}

test('preflight fails if the impossible pull request is accepted', (t) => {
  assert.equal(run(t, ['preflight'], { answer: '', exit: 0 }).status, 1);
});

test('a refused pull request names the pushed branch, its commit and the command that finishes it', (t) => {
  const { status, output } = run(t, ['open', 'release/sneat-libs-1.2.3-9', '1.2.3'], { answer: 'refused', exit: 1 });
  assert.equal(status, 1);
  // The branch's commit, not the checkout's: a person may be resuming from main.
  assert.ok(output.includes(`release/sneat-libs-1.2.3-9 is pushed at ${pushed}. Do not prepare another release`), output);
  assert.match(output, /not SNEAT_CI_READWRITE_TOKEN/);
  assert.ok(output.includes(`  export GITHUB_REPOSITORY=sneat-co/sneat-libs GH_TOKEN="$(gh auth token)"
  tools/release-pr.sh open release/sneat-libs-1.2.3-9 1.2.3
  gh workflow run ci.yml --repo sneat-co/sneat-libs --ref release/sneat-libs-1.2.3-9
`), output);
});

test('the pull request is opened from the release branch to main', (t) => {
  const { status, calls } = run(t, ['open', 'release/b', '1.2.3'], { answer: '', exit: 0 });
  assert.equal(status, 0);
  assert.match(calls, /^pr create --base main --head release\/b --title chore\(release\): prepare 1\.2\.3 --body /);
});

test('the release workflow proves the permission before it generates or pushes, with the token that opens the pull request', () => {
  const workflow = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');
  const step = `
      - name: Prove the release pull request can be opened
        env:
          GH_TOKEN: \${{ github.token }}
        run: tools/release-pr.sh preflight
      - `;
  const preflight = workflow.indexOf(step);
  assert.ok(preflight > 0);
  assert.ok(preflight < workflow.indexOf('pnpm nx release'));
  assert.ok(preflight < workflow.indexOf('git push'));
  assert.match(workflow, /REPOSITORY_TOKEN: \$\{\{ github\.token \}\}/);
  const open = workflow.indexOf('\n          GH_TOKEN="${REPOSITORY_TOKEN}" tools/release-pr.sh open "${branch}" "${VERSION}"\n');
  assert.ok(open > workflow.indexOf('git push'));
  assert.ok(workflow.indexOf('\n          GH_TOKEN="${REPOSITORY_TOKEN}" gh workflow run ci.yml --ref "${branch}"') > open);
  assert.ok(statSync(script).mode & 0o100, 'the workflow runs the script directly');
});
