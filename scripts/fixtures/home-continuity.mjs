import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

// Drives the built UI; the caller supplies an isolated RPC recorder, never a native backend.
export async function checkHomeContinuity({ page, origin, actions, settleSend, screenshot }) {
  const home = page.locator('.home-view .composer');
  const input = home.locator('textarea');
  const menu = page.locator('.composer-popover');
  const goNew = async () => {
    await page.getByRole('button', { name: '打开任务列表', exact: true }).click();
    await page.getByRole('button', { name: '新聊天', exact: true }).click();
    await home.waitFor();
  };
  const selectMenuItem = async (trigger, title) => {
    await trigger.click();
    await menu.getByRole('menuitemradio', { name: title }).click();
    await menu.waitFor({ state: 'detached' });
  };
  async function send(text) {
    const start = actions.length;
    await input.fill(text);
    await home.locator('.composer-send').click();
    for (let i = 0; i < 200 && !actions.slice(start).some(a => a.method === 'turn/start'); i++) await wait(25);
    const writes = actions.slice(start);
    assert.equal(writes.filter(action => action.method === 'turn/start').length, 1);
    assert.equal(writes.filter(action => action.method === 'thread/start').length, 1);
    settleSend();
    await page.locator('.thread-screen .composer').waitFor();
    return Object.fromEntries(writes.map(write => [write.method, write.params]));
  }

  // A saved chat may omit its own permission: only the current project's verified default may label the control.
  const threadPermission = page.locator('.thread-screen .composer-permission').first();
  const plainPermission = '访问权限';
  const projectDefault = plainPermission + '：默认权限';
  const projectPath = '**/api/permissions?cwd=%2Fproject';
  await threadPermission.getByText('默认权限', { exact: true }).waitFor({ state: 'attached' });
  assert.equal(await threadPermission.getAttribute('aria-label'), projectDefault);
  for (const failed of [false, true]) {
    let finish;
    const gate = new Promise(resolve => { finish = resolve; });
    const handler = async route => {
      await gate;
      await route.fulfill(failed ? { status: 503, json: { error: 'Project settings unavailable' } }
        : { json: { data: [{ id: ':read-only', allowed: true }], defaultProfile: null } });
    };
    await page.route(projectPath, handler);
    try {
      const requested = page.waitForRequest(projectPath);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await requested;
      await page.locator('.message-stream').getByText('A short final reply.', { exact: true }).waitFor();
      assert.equal(await threadPermission.isDisabled(), true);
      assert.equal(await threadPermission.getAttribute('aria-label'), plainPermission);
      const completed = page.waitForResponse(projectPath);
      finish();
      await completed;
      if (failed) await page.locator('.error-banner').waitFor();
      else await page.waitForFunction(() => !document.querySelector('.thread-screen .composer-permission')?.disabled);
      assert.equal(await threadPermission.getAttribute('aria-label'), plainPermission);
      assert.equal(await threadPermission.isDisabled(), failed);
    } finally {
      finish();
      await page.unroute(projectPath, handler);
    }
  }
  await page.reload();
  await threadPermission.getByText('默认权限', { exact: true }).waitFor({ state: 'attached' });
  assert.equal(await threadPermission.getAttribute('aria-label'), projectDefault);

  await goNew();
  await home.getByRole('button', { name: '跟随桌面 · Codex Demo，跟随桌面 · 高' }).waitFor();
  const homeModelValue = await home.locator('.composer-setting').getAttribute('aria-label');
  await page.screenshot({ path: screenshot });
  const inherited = await send('Follow the Desktop defaults');
  assert.equal(Object.hasOwn(inherited, 'thread/settings/update'), false);
  for (const params of Object.values(inherited)) {
    for (const field of ['model', 'effort', 'config', 'permissions', 'approvalPolicy', 'approvalsReviewer', 'collaborationMode']) {
      assert.equal(Object.hasOwn(params, field), false, 'inherited RPC unexpectedly contained ' + field);
    }
  }

  await goNew();
  await home.locator('.composer-setting').click();
  await menu.getByRole('menuitem', { name: /模型/ }).click();
  await menu.getByRole('menuitemradio', { name: /Alternate model/ }).click();
  await menu.waitFor({ state: 'detached' });
  await selectMenuItem(home.locator('.composer-setting'), '轻度');
  await selectMenuItem(home.locator('.composer-permission'), /只读/);
  await home.getByRole('button', { name: '添加文件和上下文' }).click();
  await menu.getByRole('menuitem', { name: /计划模式/ }).click();
  await home.locator('.composer-plan').waitFor();
  const explicit = await send('Use the chosen plan settings');
  assert.equal(explicit['thread/start'].model, 'alternate');
  assert.equal(explicit['thread/start'].permissions, ':read-only');
  for (const method of ['thread/settings/update', 'turn/start']) {
    const params = explicit[method];
    assert.equal(params.effort, 'low');
    assert.equal(params.collaborationMode.mode, 'plan');
    assert.deepEqual(params.collaborationMode.settings, { model: 'alternate', reasoning_effort: 'low', developer_instructions: null });
  }
  assert.equal(explicit['turn/start'].model, 'alternate');

  // Hold the new root's settings until after sending. Neither the old choices nor a slow read may own that write.
  await goNew();
  await selectMenuItem(home.getByRole('button', { name: '选择项目' }), /Fixture project/);
  await selectMenuItem(home.locator('.composer-permission'), /只读/);
  let releaseSettings;
  const gate = new Promise(resolve => { releaseSettings = resolve; });
  const path = '**/api/permissions?cwd=%2Fsecond';
  await page.route(path, async route => { await gate; await route.fulfill({ status: 503, json: { error: 'fixture unavailable' } }).catch(() => {}); });
  await page.getByRole('combobox', { name: '项目根目录' }).selectOption('/second');
  assert.equal(await home.locator('.composer-permission').isDisabled(), true);
  assert.doesNotMatch(await home.locator('.composer-setting').getAttribute('aria-label'), /Codex Demo|Alternate model/);
  const nextRoot = await send('Use the new project root');
  releaseSettings();
  assert.equal(nextRoot['thread/start'].cwd, '/second');
  assert.equal(Object.hasOwn(nextRoot['thread/start'], 'permissions'), false);
  await page.unroute(path);

  // The returning-device hint may reveal the shell, but never previous private drafts before a verified response.
  await page.evaluate(() => {
    sessionStorage.setItem('draft:home', 'Previous private draft');
    sessionStorage.setItem('edit-draft:a:item', 'Previous private edit');
    sessionStorage.setItem('composer-context:omitted', '1');
    sessionStorage.setItem('fixture-preference', 'keep');
  });
  let resolveAuth;
  const authGate = new Promise(resolve => { resolveAuth = resolve; });
  for (const authPath of ['**/api/auth/status', '**/api/bootstrap']) await page.route(authPath, async route => {
    await authGate;
    await route.fulfill({ json: { configured: true, authenticated: false, workspace: null } }).catch(() => {});
  });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await home.waitFor();
  assert.equal(await input.inputValue(), '');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('draft:home')), 'Previous private draft');
  resolveAuth();
  await page.locator('input[type="password"]').waitFor();
  assert.deepEqual(await page.evaluate(() => [sessionStorage.getItem('draft:home'), sessionStorage.getItem('edit-draft:a:item'),
    sessionStorage.getItem('composer-context:omitted'), sessionStorage.getItem('fixture-preference')]), [null, null, null, 'keep']);
  return { homeInherit: true, homeModelValue, inheritedRequestFieldsOmitted: true, planOverrides: true,
    permissionRootIsolation: true, savedThreadPermissionFallback: true, returningDraftPrivacy: true };
}
