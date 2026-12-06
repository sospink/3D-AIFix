import test from 'node:test';
import assert from 'node:assert/strict';
import { APPLICATION_NAVIGATION, createNavigationHistory } from '../app/navigationHistory';

/** A deterministic History stack; confirms entries, not browser animation timing. */
function platform() {
  const entries: { url: string; state: unknown }[] = [{ url: '/', state: { retained: 'existing state' } }];
  let index = 0;
  const listeners: { type: string; callback: EventListener; capture: boolean }[] = [];
  const target = {
    location: { pathname: '/', search: '', hash: '' },
    history: {
      get state() { return entries[index].state; },
      replaceState(state: unknown, _unused: string, url: string) { entries[index] = { state, url }; sync(); },
      pushState(state: unknown, _unused: string, url: string) {
        entries.splice(index + 1); entries.push({ state, url }); index += 1; sync();
      },
      go(delta: number) {
        const next = index + delta;
        assert.ok(next >= 0 && next < entries.length, 'Traversal must restore an existing entry');
        index = next; sync(); target.dispatchEvent(new Event('popstate'));
      },
    },
    addEventListener(type: string, callback: EventListener, capture = false) { listeners.push({ type, callback, capture }); },
    removeEventListener(type: string, callback: EventListener) {
      const found = listeners.findIndex(value => value.type === type && value.callback === callback);
      if (found >= 0) listeners.splice(found, 1);
    },
    dispatchEvent(event: Event) {
      let stopped = false;
      event.stopImmediatePropagation = () => { stopped = true; };
      for (const listener of [...listeners].sort((a, b) => Number(b.capture) - Number(a.capture))) {
        if (stopped) break;
        if (listener.type === event.type) listener.callback(event);
      }
      return true;
    },
  };
  function sync() {
    const url = new URL(entries[index].url, 'http://localhost:3000');
    target.location = { pathname: url.pathname, search: url.search, hash: url.hash };
  }
  return { target: target as unknown as Window, entries, currentIndex: () => index };
}

test('cancelled Back and Forward restore the exact entry before any shell unmount; confirmation occurs once', () => {
  const stack = platform(), navigation = createNavigationHistory(stack.target);
  const dispose = navigation.listen();
  let observed = 0, asked = 0;
  stack.target.addEventListener('popstate', () => { observed += 1; });
  navigation.push('/?page=workspace');
  navigation.push('/?page=studio&asset=a');
  navigation.guard.current = () => { asked += 1; return false; };
  stack.target.history.go(-1);
  assert.equal(stack.target.location.search, '?page=studio&asset=a');
  assert.equal(stack.currentIndex(), 2);
  assert.equal(stack.entries.length, 3, 'Cancelled Back must not discard Forward history');
  assert.equal(observed, 0, 'Neither shell may process the blocked traversal or its restoration');
  assert.equal(asked, 1);
  navigation.guard.current = () => true;
  stack.target.history.go(-1);
  assert.equal(stack.target.location.search, '?page=workspace');
  assert.equal(observed, 1);
  navigation.guard.current = () => { asked += 1; return false; };
  stack.target.history.go(1);
  assert.equal(stack.target.location.search, '?page=workspace');
  assert.equal(stack.currentIndex(), 1);
  assert.equal(stack.entries.length, 3);
  assert.equal(asked, 2);
  assert.equal(observed, 1);
  dispose();
});

test('authorized app actions use a distinct event, preserve initial state and do not ask twice', () => {
  const stack = platform(), navigation = createNavigationHistory(stack.target);
  navigation.listen();
  let asked = 0, appEvents = 0;
  navigation.guard.current = () => { asked += 1; return false; };
  stack.target.addEventListener(APPLICATION_NAVIGATION, () => { appEvents += 1; });
  navigation.push('/?page=assets');
  assert.equal(appEvents, 1);
  assert.equal(asked, 0, 'push is called only after the action has already passed its leave guard');
  assert.equal((stack.entries[0].state as Record<string, unknown>).retained, 'existing state');
  navigation.guard.current = null;
  stack.target.history.go(-1);
  assert.equal(stack.target.location.pathname, '/');
  assert.equal(stack.target.location.search, '');
});
