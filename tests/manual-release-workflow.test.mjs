import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const load = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');

for (const env of ['staging','production']) {
  test(env+' GitHub release is explicitly dispatched and backs up before remote mutation',()=>{
    const workflow=load('.github/workflows/manual-'+env+'.yml');
    assert.match(workflow,/workflow_dispatch:/);
    assert.doesNotMatch(workflow,/\n\s+(push|schedule|pull_request|workflow_run):/);
    assert.match(workflow,new RegExp('environment: '+env));
    // The repository does not currently commit package-lock.json; npm ci and setup-node npm cache would fail.
    assert.doesNotMatch(workflow,/cache: npm/);
    assert.doesNotMatch(workflow,/run: npm ci/);
    assert.equal((workflow.match(/run: npm install --no-audit --no-fund/g)||[]).length,2);
    assert.match(workflow,/scripts\/github-d1-backup\.sh/);
    assert.match(workflow,/actions\/upload-artifact@v4/);
    assert.match(workflow,/if-no-files-found: error/);
    assert.ok(workflow.indexOf('github-d1-backup.sh') < workflow.indexOf('upload-artifact@v4'));
    assert.ok(workflow.indexOf('upload-artifact@v4') < workflow.indexOf('github-deploy.sh'));
    assert.match(workflow,/D1_BACKUP_PASSPHRASE: \$\{\{ secrets.D1_BACKUP_PASSPHRASE \}\}/);
  });
}
test('production additionally gates main, E2E, security review and fresh main head',()=>{
  const workflow=load('.github/workflows/manual-production.yml');
  const deploy=load('scripts/github-deploy.sh');
  assert.match(workflow,/refs\/heads\/main/);
  assert.match(workflow,/E2E REVIEWED/);
  assert.match(workflow,/SECURITY REVIEWED/);
  assert.match(deploy,/git ls-remote origin refs\/heads\/main/);
  assert.match(deploy,/GITHUB_SHA/);
});
test('GitHub backup encrypts plain SQL before upload and never uploads plaintext',()=>{
  const script=load('scripts/github-d1-backup.sh');
  assert.match(script,/openssl enc -aes-256-cbc/);
  assert.match(script,/trap 'rm -rf/);
  for (const env of ['staging','production']) {
    const workflow=load('.github/workflows/manual-'+env+'.yml');
    assert.match(workflow,/path: backups\/carehold-.*\.sql\.enc/);
  }
});

test('release builds enable Homebase consent and rehearse encrypted backup before upload',()=>{
  for(const env of ['staging','production']) {
    const workflow=load('.github/workflows/manual-'+env+'.yml');
    assert.match(workflow,/run: npm run build:homebase/);
  }
  const backup=load('scripts/github-d1-backup.sh');
  assert.match(backup,/openssl enc -d -aes-256-cbc/);
  assert.match(backup,/cmp -s/);
  assert.match(backup,/python3 scripts\/rehearse-release-backup\.py/);
});
