import assert from 'node:assert/strict';

// Isolated Chromium's input method editor generates the native composition/input events.
// Chromium dispatches the composing Enter and the legacy 229 Enter as trusted keyboard input.
export async function checkEditorContinuity({ page, input, actions, refresh }) {
  const start = actions.length;
  const session = await page.context().newCDPSession(page);
  const mark = 'Reconciled read-only history marker.';
  const selector = '**/api/thread/open?**';
  const interceptor = async route => {
    const upstream = await route.fetch();
    const body = await upstream.json();
    body.items = [...body.items, { turnId: 'latest', item: {
      type: 'agentMessage', id: 'ime-read-check', phase: 'final_answer', text: mark
    }, startedAtMs: null, completedAtMs: null }];
    await route.fulfill({ response: upstream, json: body });
  };
  try {
    await input.fill('Before  after');
    await input.evaluate(el => {
      el.setSelectionRange(7, 7);
      el.__fixtureImeEvents = [];
      const keys = el.__fixtureImeKeys = [];
      document.addEventListener('keydown', function capture(event) {
        if (event.target !== el || event.key !== 'Enter') return;
        keys.push([event.isTrusted, event.isComposing, event.keyCode, event.defaultPrevented]);
        if (keys.length === 2) document.removeEventListener('keydown', capture);
      });
      for (const name of ['compositionstart', 'compositionupdate', 'compositionend']) {
        el.addEventListener(name, event => el.__fixtureImeEvents.push({ name, trusted: event.isTrusted }));
      }
    });
    await session.send('Input.imeSetComposition', { text: '中文', selectionStart: 0, selectionEnd: 2 });
    await page.waitForFunction(() => document.activeElement?.value === 'Before 中文 after');
    const sendButton = page.locator('.thread-screen .composer-send');
    await page.waitForFunction(el => el?.disabled === false, await sendButton.elementHandle());
    const enter = async virtualKey => {
      for (const type of ['rawKeyDown', 'keyUp']) await session.send('Input.dispatchKeyEvent', {
        type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: virtualKey
      });
    };
    await enter(13);
    await session.send('Input.insertText', { text: '中文' });
    await enter(229);
    const state = await input.evaluate(el => ({ value: el.value, events: el.__fixtureImeEvents, keys: el.__fixtureImeKeys }));
    assert.deepEqual(state.keys, [[true, true, 13, false], [true, false, 229, false]],
      'Leave the active composition and the legacy IME confirmation to the input method');
    assert.equal(state.value, 'Before 中文 after');
    for (const name of ['compositionstart', 'compositionupdate', 'compositionend']) {
      assert.ok(state.events.some(event => event.name === name && (name === 'compositionend' || event.trusted)), 'Missing ' + name);
    }

    await input.evaluate(el => el.setSelectionRange(7, 9, 'backward'));
    const before = await input.elementHandle();
    await page.route(selector, interceptor);
    refresh();
    await page.locator('.message-stream').getByText(mark, { exact: true }).waitFor({ timeout: 10000 });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.deepEqual(await before.evaluate(el => ({
      same: el === document.activeElement && el.isConnected, value: el.value, start: el.selectionStart,
      end: el.selectionEnd, direction: el.selectionDirection
    })), { same: true, value: 'Before 中文 after', start: 7, end: 9, direction: 'backward' });
    assert.deepEqual(actions.slice(start), [], 'IME Enter or read-only reconciliation issued a native write');
    return { imeEnter: true, selectionAfterRead: true };
  } finally {
    await page.unroute(selector, interceptor);
    await session.detach();
    await input.fill('');
  }
}
