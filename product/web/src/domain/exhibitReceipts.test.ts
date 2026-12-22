import assert from 'node:assert/strict';
import test from 'node:test';
import { rememberGeneration, rememberReceipt, restoreGeneration, tabReceipts } from '../features/exhibits/pendingGeneration';

function useTab() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  return () => Object.defineProperty(globalThis, 'sessionStorage', {configurable:true, value:storage});
}

test('refresh restores an exact submission and another tab or draft cannot replace it', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const first=useTab(), second=useTab();
  try {
    first();
    const attempt = {kind:'SCENE' as const, prompt:'庭院', requestKey:'first-request-001',revision:7,started:100,uncertain:false};
    rememberGeneration('draft-a',attempt);
    second();
    assert.equal(restoreGeneration('draft-a'), undefined);
    rememberReceipt('draft-a','SCENE','foreign-receipt');
    first();
    assert.deepEqual(restoreGeneration('draft-a'),{...attempt,uncertain:true});
    assert.deepEqual(tabReceipts('draft-a'),{});
    assert.equal(restoreGeneration('draft-b'),undefined);
    rememberReceipt('draft-a','SCENE','exact-receipt');
    rememberGeneration('draft-a');
    assert.equal(tabReceipts('draft-a').SCENE,'exact-receipt');
    assert.equal(restoreGeneration('draft-a'),undefined);
  } finally {
    if(previous) Object.defineProperty(globalThis,'sessionStorage',previous);
    else Reflect.deleteProperty(globalThis,'sessionStorage');
  }
});
