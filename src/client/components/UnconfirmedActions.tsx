import { useSyncExternalStore } from 'react';
import { releaseCheckedAction, subscribeIntents, unconfirmedActions } from '../action-intents';

const labels: Record<string, string> = {
  'turn/start': '发送', 'turn/steer': '引导', 'turn/interrupt': '停止任务',
  'thread/queue/add': '加入队列', 'thread/queue/update': '修改队列', 'thread/queue/delete': '移出队列',
  'thread/queue/start': '启动队列', 'thread/start': '创建聊天', 'thread/name/set': '重命名',
  'thread/archive': '归档', 'thread/unarchive': '取消归档', 'thread/settings/update': '更新设置',
  'thread/goal/set': '设置目标', 'thread/goal/clear': '清除目标', 'thread/compact/start': '压缩上下文',
  'thread/fork': '分支', 'thread/revert': '回退', 'review/start': '审阅', 'project/create': '创建项目',
  'fs/createDirectory': '创建目录'
};

export function UnconfirmedActions({ title }: { title: (id: string) => string | undefined }) {
  const actions = useSyncExternalStore(subscribeIntents, unconfirmedActions, unconfirmedActions);
  if (!actions.length) return null;
  return <div className="workspace-errors" role="region" aria-label="待核对操作">
    {actions.map((action, index) => {
      const thread = action.threadId ? title(action.threadId) ?? '未载入的会话' : '工作区';
      const time = action.startedAt ? new Date(action.startedAt).toLocaleString() : '上次访问';
      const label = `${thread} · ${labels[action.method] ?? action.method} · ${time}`;
      return <div className="error-banner pending-action" role="alert" key={action.id}>
        <span>结果尚未确认（{index + 1}/{actions.length}）　{label}</span>
        <button type="button" onClick={() => {
          if (window.confirm(`${label}\n请先核对 Desktop 记录。若已执行，再次提交会重复。确定只解除这条记录的保护？不会自动重发。`)) {
            releaseCheckedAction(action.id);
          }
        }}>已核对记录，允许重新提交</button>
      </div>;
    })}
  </div>;
}
