import test from 'node:test';
import assert from 'node:assert/strict';
import { WORKSPACE_VIEWS,workspaceView,viewIncludes,matchesRiskFilter } from './workspace-nav.mjs';

test('Personal recognizes all seven views and retains legacy section bookmarks',()=>{
  assert.equal(Object.keys(WORKSPACE_VIEWS).length,7);
  for(const view of Object.keys(WORKSPACE_VIEWS))assert.equal(workspaceView('#'+view),view);
  assert.equal(workspaceView(''), 'overview');
  assert.equal(workspaceView('#reactive-panel'),'protection');
  assert.equal(workspaceView('#personal-tools'),'wallets');
  assert.equal(workspaceView('#monitoring-permissions'),'activity');
  assert.equal(workspaceView('#observations'),'alerts');
  assert.equal(workspaceView('#unknown'),'overview');
});
test('activity and alerts share observation records without showing unrelated sections',()=>{
  assert.equal(viewIncludes('activity alerts','activity'),true);
  assert.equal(viewIncludes('activity alerts','alerts'),true);
  assert.equal(viewIncludes('activity alerts','wallets'),false);
  assert.equal(viewIncludes('protection','protection'),true);
});
test('alert default retains all non-informational risk signals',()=>{
  for(const level of ['high','review','unknown'])assert.equal(matchesRiskFilter(level,'attention'),true);
  assert.equal(matchesRiskFilter('info','attention'),false);
  assert.equal(matchesRiskFilter('info','all'),true);
  assert.equal(matchesRiskFilter('review','high'),false);
});
