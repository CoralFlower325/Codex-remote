import {
  ArrowLeft, ArrowUp, Check, ChevronDown, ChevronRight, Eye, Folder,
  LoaderCircle, ShieldAlert, ShieldCheck, Square, X, Plus, MessageSquare, Sparkles, ListTodo,
  FileText, RotateCw
} from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { v4 as randomUUID } from 'uuid';
import { permissionDescription, permissionLabel, type PermissionProfile } from '../../shared/permissions';
import type { ComposerAttachment, ComposerDocumentAttachment, ComposerImageAttachment, ContextUsage, ModelInfo, ProjectInfo, SkillInfo, SkillsResult } from '../types';
import {
  findModelInfo,
  modelDisplayName,
  reasoningLabel,
  reasoningOptionsForModel,
  reasoningOptionsWithInherit
} from '../workspace-model';
import { fastTier, tierLabel, type ComposerSpeed } from '../service-tier';
import type { DesktopModelDefaults } from '../new-thread-defaults';
import { findSlashCommand, parseSlashQuery, slashOptions, type SlashCommandId, type SlashOption } from '../slash-commands';
import { composerKeyboardAction } from '../composer-keyboard';
import { SlashMenu } from './SlashMenu';
import { ImagePreview } from './ImagePreview';
import { useComposerDraft } from './ComposerDrafts';
import { submittedComposerDraft, type ComposerInput } from '../composer-drafts';
import { retainDocuments, uploadDocument } from '../document-attachments';
import { PreviewLink } from './PreviewLinks';
import { ComposerAddMenu } from './ComposerAddMenu';
import { documentAccept, isSupportedDocumentName } from '../../shared/document-formats';

export interface ComposerProps {
  variant: 'home' | 'thread';
  layout: 'desktop' | 'mobile';
  model: string;
  effort: string;
  speed?: ComposerSpeed;
  inheritedModel?: string | undefined;
  inheritedEffort?: string | undefined;
  modelLabel?: string | undefined;
  controlModelLabel?: string | undefined;
  effortLabel?: string | undefined;
  desktopModelDefaults?: DesktopModelDefaults | undefined;
  desktopModelDefaultsLoading?: boolean | undefined;
  models: ModelInfo[];
  permissions: string;
  permissionProfiles: PermissionProfile[];
  onPermissionsChange: (permissions: string) => Promise<void>;
  projects?: ProjectInfo[];
  selectedProjectId?: string;
  activeTurnId?: string | null;
  focusRequest?: number;
  insertRequest?: { id: number; text: string } | null;
  draftKey?: string;
  temporary?: boolean;
  queueMessages?: boolean;
  initialInput?: { text: string; attachments: ComposerAttachment[]; skills: SkillInfo[] };
  disabled?: boolean;
  placeholder?: string;
  onProjectChange?: (projectId: string) => void;
  onModelChange: (model: string) => void | Promise<void>;
  onEffortChange: (effort: string) => void | Promise<void>;
  onSubmit: (text: string, attachments: ComposerAttachment[], skills: SkillInfo[], submitted?: ComposerInput) => Promise<void>;
  onCommand: (command: SlashCommandId, argument: string) => Promise<void>;
  loadSkills: () => Promise<SkillsResult>;
  skillScope: string;
  hasSavedThread: boolean;
  mode: 'default' | 'plan';
  contextUsage?: ContextUsage;
  onStop?: () => Promise<void>;
  onError: (error: unknown) => void;
}

export type ComposerCommandProps = Pick<ComposerProps, 'onCommand' | 'loadSkills' | 'skillScope' | 'hasSavedThread' | 'mode' | 'speed'>;

export function Composer({
  variant, layout, model, effort, speed, inheritedModel = '', inheritedEffort = '', modelLabel, controlModelLabel, effortLabel,
  desktopModelDefaults, desktopModelDefaultsLoading = false, models, permissions, permissionProfiles, onPermissionsChange,
  projects = [], selectedProjectId = '', activeTurnId, focusRequest = 0, insertRequest,
  draftKey = variant, disabled = false, placeholder, onProjectChange,
  onModelChange, onEffortChange, onSubmit, onStop, onError, contextUsage,
  onCommand, loadSkills, skillScope, hasSavedThread, mode, temporary = false, initialInput, queueMessages = false,
}: ComposerProps) {
  const controlId = useId();
  const { text: draft, attachments, skills: selectedSkills, sending, owner, problem, recoveryNotice } = useComposerDraft(draftKey, temporary, initialInput);
  const showProblem = (error: unknown) =>
    owner.update(current => ({ ...current, problem: error instanceof Error ? error.message : String(error) }));
  const setDraft = (text: string) => owner.update(current => ({ ...current, text }));
  const setSending = (sending: boolean) => owner.update(current => ({ ...current, sending }));
  const setAttachments = (change: ComposerAttachment[] | ((current: ComposerAttachment[]) => ComposerAttachment[])) =>
    owner.update(current => ({ ...current, attachments: typeof change === 'function' ? change(current.attachments) : change }));
  const setSelectedSkills = (change: SkillInfo[] | ((current: SkillInfo[]) => SkillInfo[])) =>
    owner.update(current => ({ ...current, skills: typeof change === 'function' ? change(current.skills) : change }));
  const [changing, setChanging] = useState(false);
  const changingRef = useRef(false);
  const [stopping, setStopping] = useState(false);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [skillsError, setSkillsError] = useState<string | null>(null);
  const [skillsRequest, setSkillsRequest] = useState(0);
  const [focused, setFocused] = useState(false);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [menu, setMenu] = useState<'settings' | 'models' | 'effort' | 'speed' | 'permissions' | 'projects' | 'add' | null>(null);
  const [renderedMenu, setRenderedMenu] = useState<typeof menu>(null);
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({});
  const draftRef = useRef(draft);
  const inserted = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const permissionButtonRef = useRef<HTMLButtonElement>(null);
  const projectButtonRef = useRef<HTMLButtonElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const commandRunningRef = useRef(false);
  const skillsLoaderRef = useRef(loadSkills);
  const skillScopeRef = useRef(skillScope);
  skillsLoaderRef.current = loadSkills;
  const contextWindow = contextUsage?.modelContextWindow;
  const usedTokens = contextUsage?.last.totalTokens;
  const contextPercent = contextWindow && usedTokens != null
    ? Math.min(100, Math.max(0, usedTokens / contextWindow * 100)) : null;
  const modelInfo = findModelInfo(models, model || inheritedModel);
  const hasFast = Boolean(fastTier(modelInfo));
  const speedLabel = speed?.choice === 'fast' ? '快速 Fast' : speed?.choice === 'standard' ? '标准' : '跟随桌面';
  const settingsOpen = menu === 'models' || menu === 'settings' || menu === 'effort' || menu === 'speed';
  const effortOptions = useMemo(() => {
    const options = reasoningOptionsWithInherit(modelInfo);
    return variant === 'home' ? options.filter(option => option.value !== '') : options;
  }, [modelInfo, variant]);
  const inheritsDesktop = variant === 'home' && !model;
  const displayModel = modelLabel ?? modelDisplayName(models, model);
  const displayEffort = effortLabel ?? (effort
    ? reasoningLabel(modelInfo, effort)
    : desktopModelDefaultsLoading ? '读取中' : '跟随桌面');
  const compactModel = controlModelLabel ?? (inheritsDesktop ? '桌面继承' : displayModel);
  const compactEffort = displayEffort.replace(/^跟随桌面 · /, inheritsDesktop ? '桌面 · ' : '');
  const activeMenu = menu ?? renderedMenu;
  const popoverPhase = menu ? 'enter' : 'exit';
  const menuLabel = activeMenu === 'add' ? '添加'
    : activeMenu === 'permissions' ? '访问权限'
      : activeMenu === 'models' ? '模型'
        : activeMenu === 'projects' ? '项目' : activeMenu === 'settings' ? '模型设置'
          : activeMenu === 'speed' ? '速度' : '推理强度';
  draftRef.current = draft;
  const slashQuery = parseSlashQuery(draft);
  const slashOpen = focused && Boolean(slashQuery) && !slashDismissed && !menu && !sending && !disabled;
  const skillsOnly = /^\/skills[ \t]/i.test(draft);
  const options = useMemo(() => slashOptions(slashQuery ?? { name: '', argument: '' }, skills, {
    hasThread: hasSavedThread, running: Boolean(activeTurnId), skillsOnly
  }), [slashQuery?.name, slashQuery?.argument, skills, hasSavedThread, activeTurnId, skillsOnly]);
  const slashId = `slash-${controlId}`;

  // Keep only the outgoing surface alive for its exit; the active menu
  // always wins immediately, including rapid reopen and submenu changes.
  useEffect(() => {
    if (menu || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setRenderedMenu(menu);
      return;
    }
    if (!renderedMenu) return;
    const timer = window.setTimeout(() => setRenderedMenu(null), 140);
    return () => window.clearTimeout(timer);
  }, [menu, renderedMenu]);

  const updateDraft = (text: string) => {
    draftRef.current = text;
    setDraft(text);
    setSlashDismissed(false);
  };

  useEffect(() => {
    if (!insertRequest || inserted.current === insertRequest.id) return;
    inserted.current = insertRequest.id;
    updateDraft([draftRef.current, insertRequest.text].filter(Boolean).join('\n'));
    textareaRef.current?.focus({ preventScroll: true });
  }, [insertRequest]);
  useEffect(() => {
    setSlashIndex(Math.max(0, options.findIndex((option) => !option.disabledReason)));
  }, [draft, skills, hasSavedThread, activeTurnId]);
  useEffect(() => {
    if (skillScopeRef.current === skillScope) return;
    skillScopeRef.current = skillScope;
    setSkills([]);
    setSelectedSkills([]);
    setSkillsError(null);
  }, [skillScope]);
  useEffect(() => {
    if (!slashOpen && menu !== 'add') return;
    let cancelled = false;
    setSkillsLoading(true);
    void skillsLoaderRef.current().then((result) => {
      if (cancelled) return;
      setSkills(result.skills);
      setSkillsError(result.errors.length ? `部分技能读取失败：${result.errors[0]?.message}` : null);
    }).catch((error: Error) => {
      if (!cancelled) setSkillsError(`无法读取技能：${error.message}`);
    }).finally(() => { if (!cancelled) setSkillsLoading(false); });
    return () => { cancelled = true; };
  }, [slashOpen, menu, skillScope, skillsRequest]);

  const upload = async (attachment: ComposerDocumentAttachment) => {
    if (!attachment.file) return;
    setAttachments(current => current.map(entry => entry.id === attachment.id
      ? { ...attachment, status: 'uploading' as const, error: '' } : entry));
    try {
      const document = await uploadDocument(attachment.file, attachment.id);
      setAttachments(current => current.map(entry => entry.id === attachment.id ? document : entry));
    } catch (error) {
      const message = error instanceof Error ? error.message : '上传失败，请重试。';
      setAttachments(current => current.map(entry => entry.id === attachment.id
        ? { ...attachment, status: 'failed' as const, error: message } : entry));
    }
  };
  const readImage = async (image: ComposerImageAttachment, file: File) => {
    const replace = (replacement: ComposerImageAttachment) => setAttachments(current =>
      current.map(entry => entry.id === image.id ? replacement : entry));
    try {
      if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('图片不能为空或超过 10 MB。');
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        const failed = () => reject(new Error('图片读取失败'));
        reader.onload = () => typeof reader.result === 'string' && reader.result ? resolve(reader.result) : failed();
        reader.onerror = reader.onabort = failed;
        reader.readAsDataURL(file);
      });
      replace({ id: image.id, name: file.name, kind: 'image', url });
    } catch (error) {
      replace({ ...image, status: 'failed', file, error: error instanceof Error ? error.message : '图片读取失败' });
    }
  };
  const addFiles = async (files: FileList | null) => {
    const input = fileRef.current;
    const folder = folderRef.current;
    try {
      const selected = Array.from(files ?? []);
      if (selected.length > 20) throw new Error('一次最多添加 20 个文件。');
      const results = await Promise.allSettled(selected.map(async (file) => {
        if (isSupportedDocumentName(file.name)) {
          if (file.size > 20 * 1024 * 1024 || file.size === 0) throw new Error('单个文件不能超过 20 MB，且不能为空。');
          const attachment: ComposerDocumentAttachment = { id: randomUUID(), name: file.name, kind: 'document',
            path: '', url: '', size: file.size, status: 'uploading', file };
          setAttachments(current => [...current, attachment]);
          await upload(attachment);
          return;
        }
        if (!file.type.startsWith('image/')) {
          throw new Error(`${file.name} 的格式不受支持；请选择图片、PDF、Office、文本或代码文件。`);
        }
        const image: ComposerImageAttachment = { id: randomUUID(), kind: 'image', name: file.name, url: '', status: 'reading' };
        setAttachments(current => [...current, image]);
        await readImage(image, file);
      }));
      const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      if (failed) showProblem(failed.reason);
    } catch (error) { showProblem(error); }
    finally {
      if (input) input.value = '';
      if (folder) folder.value = '';
    }
  };
  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = '0px';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [draft]);

  useEffect(() => {
    if (focusRequest > 0) textareaRef.current?.focus();
  }, [focusRequest]);

  const closeMenu = () => {
    const trigger = activeMenu === 'add' ? addButtonRef.current
      : activeMenu === 'permissions' ? permissionButtonRef.current
        : activeMenu === 'projects' ? projectButtonRef.current : settingsButtonRef.current;
    setMenu(null);
    trigger?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!menu) return;
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!composerRef.current?.contains(target) && !popoverRef.current?.contains(target)) setMenu(null);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
      }
    };
    window.addEventListener('pointerdown', dismiss);
    window.addEventListener('keydown', keydown, true);
    return () => {
      window.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('keydown', keydown, true);
    };
  }, [menu]);

  useLayoutEffect(() => {
    if (!menu) return;
    let positionFrame = 0;
    const updatePosition = () => {
      if (layout === 'mobile') {
        const top = composerRef.current?.getBoundingClientRect().top ?? window.innerHeight - 118;
        const viewport = window.visualViewport;
        const viewportTop = viewport?.offsetTop ?? 0;
        const viewportHeight = viewport?.height ?? window.innerHeight;
        setPopoverStyle({
          position: 'fixed', left: 12, right: 12, width: 'auto',
          bottom: window.innerHeight - top + 8,
          maxHeight: Math.min(menu === 'add' ? 440 : viewportHeight * .58,
            viewportHeight * (menu === 'add' ? .48 : .58), Math.max(180, top - viewportTop - 8)),
          transformOrigin: '50% 100%'
        });
        return;
      }
      const trigger = menu === 'add' ? addButtonRef.current
        : menu === 'permissions' ? permissionButtonRef.current
          : menu === 'projects' ? projectButtonRef.current : settingsButtonRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const alignStart = menu === 'permissions' || menu === 'projects' || menu === 'add';
      const width = Math.min(menu === 'add' ? 352 : alignStart ? 296 : 276, window.innerWidth - 24);
      setPopoverStyle({
        position: 'fixed',
        left: Math.max(12, Math.min(alignStart ? rect.left : rect.right - width, window.innerWidth - width - 12)),
        width,
        bottom: window.innerHeight - rect.top + 8,
        maxHeight: Math.max(120, rect.top - 20),
        transformOrigin: alignStart ? 'left bottom' : 'right bottom'
      });
    };
    const schedulePosition = () => {
      cancelAnimationFrame(positionFrame);
      positionFrame = requestAnimationFrame(updatePosition);
    };
    updatePosition();
    const focusFrame = requestAnimationFrame(() => {
      const root = popoverRef.current;
      (root?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ??
        root?.querySelector<HTMLButtonElement>('[role="menuitemradio"], [role="menuitem"]'))?.focus({
          preventScroll: true
        });
    });
    const viewport = window.visualViewport;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedulePosition);
    if (composerRef.current) observer?.observe(composerRef.current);
    window.addEventListener('resize', schedulePosition);
    viewport?.addEventListener('resize', schedulePosition);
    viewport?.addEventListener('scroll', schedulePosition);
    return () => {
      cancelAnimationFrame(positionFrame);
      cancelAnimationFrame(focusFrame);
      observer?.disconnect();
      window.removeEventListener('resize', schedulePosition);
      viewport?.removeEventListener('resize', schedulePosition);
      viewport?.removeEventListener('scroll', schedulePosition);
    };
  }, [activeMenu, layout]);

  const changeSetting = async (action: () => void | Promise<void>) => {
    if (changingRef.current) return;
    changingRef.current = true;
    setChanging(true);
    try {
      await action();
      closeMenu();
    } catch (error) {
      onError(error);
    } finally {
      changingRef.current = false;
      setChanging(false);
    }
  };

  const attachmentsPending = () => {
    if (!owner.get().attachments.some(attachment => attachment.status)) return false;
    onError(new Error('请等待附件处理完成，或重试、移除失败的附件。'));
    return true;
  };
  const chooseSlash = async (option: SlashOption) => {
    if (commandRunningRef.current || option.disabledReason || disabled || attachmentsPending()) return;
    const source = draftRef.current;
    const query = parseSlashQuery(source);
    if (!query) return;
    if (option.skill) {
      setSelectedSkills((current) => current.some((entry) => entry.path === option.skill!.path) ? current : [...current, option.skill!]);
      updateDraft(skillsOnly ? '' : query.argument);
      textareaRef.current?.focus();
      return;
    }
    const command = option.command;
    if (!command) return;
    if (command === 'skills' || command === 'help' || command === 'goal' && !query.argument.trim()) {
      updateDraft(command === 'skills' ? '/skills ' : command === 'goal' ? '/goal ' : '/');
      textareaRef.current?.focus();
      return;
    }
    commandRunningRef.current = true;
    setSending(true);
    try {
      if (command === 'model' || command === 'reasoning' || command === 'permissions') {
        if (query.argument.trim()) {
          const value = query.argument.trim();
          if (command === 'model') {
            const entry = findModelInfo(models, value) ??
              models.find((entry) => entry.displayName.toLocaleLowerCase() === value.toLocaleLowerCase());
            if (!entry) throw new Error('没有匹配的模型，请使用 /model 选择。');
            await onModelChange(entry.model);
          } else if (command === 'reasoning') {
            const entry = effortOptions.find((entry) => entry.value === value || entry.label === value);
            if (!entry) throw new Error('当前模型不支持该推理强度，请使用 /reasoning 选择。');
            await onEffortChange(entry.value);
          } else {
            const entry = permissionProfiles.find((entry) => entry.id === value || entry.id === `:${value}` || permissionLabel(entry.id) === value);
            if (!entry || entry.allowed === false) throw new Error('没有可用的匹配权限，请使用 /permissions 选择。');
            await onPermissionsChange(entry.id);
          }
        } else setMenu(command === 'model' ? 'models' : command === 'reasoning' ? 'effort' : 'permissions');
      } else {
        await onCommand(command, query.argument.trim());
      }
      if (command === 'new') { setAttachments([]); setSelectedSkills([]); }
      if (owner.get().text === source) updateDraft(
        command === 'plan' && !['on', 'off', ''].includes(query.argument.trim()) ? query.argument : ''
      );
    } catch (error) { onError(error); }
    finally {
      commandRunningRef.current = false;
      setSending(false);
    }
  };

  const addSkill = (skill: SkillInfo) => {
    setSelectedSkills(current => current.some(entry => entry.path === skill.path) ? current : [...current, skill]);
    setMenu(null);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const beginGoal = () => {
    setMenu(null);
    if (!draftRef.current.startsWith('/goal ')) updateDraft(`/goal ${draftRef.current}`);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const beginDrawing = () => {
    const imageSkill = skills.find(skill => skill.enabled &&
      /imagegen|image generation|图片生成|绘图/i.test(`${skill.name} ${skill.interface?.displayName ?? ''}`));
    if (imageSkill) {
      addSkill(imageSkill);
      return;
    }
    setMenu(null);
    if (!draftRef.current.startsWith('请绘制：')) updateDraft(`请绘制：${draftRef.current}`);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const togglePlan = () => {
    setMenu(null);
    void onCommand('plan', mode === 'plan' ? 'off' : 'on').catch(onError);
  };

  const chooseFile = () => {
    setMenu(null);
    window.requestAnimationFrame(() => fileRef.current?.click());
  };

  const chooseFolder = () => {
    setMenu(null);
    window.requestAnimationFrame(() => folderRef.current?.click());
  };

  const submit = async () => {
    const submitted = owner.get();
    const text = submitted.text.trim();
    if (submitted.sending || disabled || changingRef.current) {
      if (changingRef.current) onError(new Error('模型设置仍在保存，请稍候再发送。'));
      return;
    }
    if (attachmentsPending()) return;
    const query = parseSlashQuery(submitted.text);
    if (query) {
      const exact = findSlashCommand(query.name);
      const option = options.find((entry) => entry.command === exact?.id && Boolean(exact)) ??
        options.find((entry) => entry.skill?.name.toLocaleLowerCase() === query.name.toLocaleLowerCase());
      if (option) {
        if (option.disabledReason) onError(new Error(option.disabledReason));
        else await chooseSlash(option);
      } else if (slashOpen && options[slashIndex] && !options[slashIndex].disabledReason) {
        await chooseSlash(options[slashIndex]);
      } else onError(new Error('未知命令，请输入 / 选择可用命令。'));
      return;
    }
    if (!text && submitted.attachments.length === 0 && submitted.skills.length === 0) return;
    setSending(true);
    try {
      await retainDocuments(submitted.attachments);
      await onSubmit(text, submitted.attachments, submitted.skills, submitted);
      owner.update(current => submittedComposerDraft(current, submitted));
    } catch (error) {
      // A transferred draft now owns the failure on the created thread.
      if (owner.get().sending) showProblem(error);
    } finally {
      setSending(false);
    }
  };

  const stop = async () => {
    if (!onStop || stopping) return;
    setStopping(true);
    try { await onStop(); }
    catch (error) { onError(error); }
    finally { setStopping(false); }
  };
  const hasComposerContent = Boolean(draft.trim()) || attachments.length > 0 || selectedSkills.length > 0;

  return (
    <div className={`composer-wrap composer-wrap--${variant}`} ref={composerRef}>
      {slashOpen && <SlashMenu id={slashId} options={options} index={slashIndex} skillsOnly={skillsOnly}
        loading={skillsLoading} error={skillsError} anchor={composerRef} layout={layout}
        onSelect={(option) => void chooseSlash(option)} onIndex={setSlashIndex} onClose={() => setSlashDismissed(true)} />}
      {renderedMenu && createPortal(
        <>
          <button type="button" className={`composer-menu-dismiss${layout === 'mobile' ? ' composer-popover-backdrop' : ''}${popoverPhase === 'exit' ? ' is-exiting' : ''}`}
            aria-label="关闭菜单" onClick={closeMenu} tabIndex={-1} />
          <div key={activeMenu} ref={popoverRef} inert={!menu}
            className={`composer-popover${layout === 'mobile' ? ' composer-popover--mobile' : ''}${activeMenu === 'add' ? ' composer-popover--add' : ''} composer-popover--${popoverPhase}`}
            style={popoverStyle} role="menu"
            aria-label={menuLabel}
            onKeyDown={(event) => {
              const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                '[role="menuitemradio"]:not(:disabled), [role="menuitem"]:not(:disabled)'
              )];
              const index = options.indexOf(document.activeElement as HTMLButtonElement);
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                options[(index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length]?.focus();
              }
              if (event.key === 'Home') { event.preventDefault(); options[0]?.focus(); }
              if (event.key === 'End') { event.preventDefault(); options.at(-1)?.focus(); }
              if (event.key === 'Tab' && layout === 'mobile') {
                const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
                if (event.shiftKey && document.activeElement === buttons[0]) {
                  event.preventDefault(); buttons.at(-1)?.focus();
                } else if (!event.shiftKey && document.activeElement === buttons.at(-1)) {
                  event.preventDefault(); buttons[0]?.focus();
                }
              } else if (event.key === 'Tab') setMenu(null);
            }}
          >
            <div className="popover-heading">
              {(activeMenu === 'models' || activeMenu === 'speed' || activeMenu === 'effort') && (
                <button type="button" className="icon-button icon-button--small" aria-label="返回模型设置"
                  title="返回模型设置" onClick={() => setMenu('settings')}><ArrowLeft size={15} /></button>
              )}
              {activeMenu !== 'add' && <span>{menuLabel}</span>}
              {layout === 'mobile' && <button type="button" className="icon-button" aria-label="关闭菜单" onClick={closeMenu}><X size={18} /></button>}
            </div>
            {activeMenu === 'add' ? <ComposerAddMenu
              skills={skills} loading={skillsLoading} error={skillsError} mode={mode}
              onChooseFile={chooseFile} onChooseFolder={chooseFolder} onGoal={beginGoal}
              onPlan={togglePlan} onDrawing={beginDrawing} onSkill={addSkill}
              onRetrySkills={() => setSkillsRequest(value => value + 1)} /> : <div className="model-list">
              {activeMenu === 'settings' ? <>
                <button type="button" role="menuitem" className="model-submenu-button" onClick={() => setMenu('models')}>
                  <span>模型</span><span className="model-submenu-value">{displayModel}</span><ChevronRight size={15} />
                </button>
                <button type="button" role="menuitem" className="model-submenu-button" onClick={() => setMenu('effort')}>
                  <span>推理强度</span><span className="model-submenu-value">{displayEffort}</span><ChevronRight size={15} />
                </button>
                {speed && <button type="button" role="menuitem" className="model-submenu-button" onClick={() => setMenu('speed')}>
                  <span>速度</span><span className="model-submenu-value">{speedLabel}</span><ChevronRight size={15} />
                </button>}
              </> : activeMenu === 'speed' && speed ? <>
                <button type="button" role="menuitemradio" className="model-option" aria-checked={speed.choice === 'follow'}
                  disabled={changing || variant === 'thread' && speed.desktop === undefined}
                  onClick={() => void changeSetting(() => speed.onChange('follow'))}>
                  <span className="model-option-copy"><span>跟随桌面</span>
                    <small>{speed.desktop === undefined ? variant === 'home' ? '创建时由桌面决定' : '未读取到项目默认速度'
                      : `项目默认：${tierLabel(speed.desktop)}`}</small></span>
                  {speed.choice === 'follow' && <Check size={15} aria-hidden="true" />}
                </button>
                <button type="button" role="menuitemradio" className="model-option" aria-checked={speed.choice === 'standard'}
                  disabled={changing} onClick={() => void changeSetting(() => speed.onChange('standard'))}>
                  <span>标准</span>{speed.choice === 'standard' && <Check size={15} aria-hidden="true" />}
                </button>
                {hasFast && <button type="button" role="menuitemradio" className="model-option" aria-checked={speed.choice === 'fast'}
                  disabled={changing} onClick={() => void changeSetting(() => speed.onChange('fast'))}>
                  <span className="model-option-copy"><span>快速 Fast</span><small>优先处理，可能消耗更多用量</small></span>
                  {speed.choice === 'fast' && <Check size={15} aria-hidden="true" />}
                </button>}
                {!hasFast && <p className="settings-note model-menu-note">当前模型未提供快速档位。</p>}
                {variant === 'thread' && <p role="status" className="settings-note model-menu-note">
                  下轮所选：{speedLabel} · 桌面回报：{tierLabel(speed.confirmed)}
                </p>}
              </> : activeMenu === 'projects' ? (
                <>
                  <button type="button" role="menuitemradio" className="model-option project-option"
                    aria-checked={!selectedProjectId} onClick={() => void changeSetting(() => onProjectChange?.(''))}>
                    <MessageSquare size={15} /><span>无项目</span>{!selectedProjectId && <Check size={15} aria-hidden="true" />}
                  </button>
                  {projects.map((project) => (
                    <button type="button" role="menuitemradio" className="model-option project-option" key={project.id}
                      title={project.roots[0]?.path} aria-checked={project.id === selectedProjectId}
                      onClick={() => void changeSetting(() => onProjectChange?.(project.id))}>
                      <Folder size={15} /><span>{project.name}</span>{project.id === selectedProjectId && <Check size={15} aria-hidden="true" />}
                    </button>
                  ))}
                </>
              ) : activeMenu === 'permissions' ? permissionProfiles.map((profile) => (
                <button type="button" role="menuitemradio" className="model-option" key={profile.id}
                  aria-checked={permissions === profile.id} title={permissionDescription(profile.id, profile.description)}
                  disabled={changing || profile.allowed === false}
                  onClick={() => void changeSetting(() => onPermissionsChange(profile.id))}>
                  <span className="model-option-copy"><span>{permissionLabel(profile.id)}</span>
                    <small>{permissionDescription(profile.id, profile.description)}</small></span>
                  {permissions === profile.id && <Check size={15} aria-hidden="true" />}
                </button>
              )) : activeMenu === 'models' ? <>
                {variant === 'home' && <button type="button" role="menuitemradio" className="model-option"
                  aria-checked={!model} title="跟随当前项目在 Codex Desktop 中生效的模型。"
                  disabled={changing} onClick={() => void changeSetting(() => onModelChange(desktopModelDefaults?.model ?? ''))}>
                  <span className="model-option-copy"><span>跟随桌面</span>
                    <small>{desktopModelDefaultsLoading ? '正在读取实际模型…'
                      : desktopModelDefaults?.model ? desktopModelDefaults.model : '由 Desktop 决定当前项目的默认模型'}</small></span>
                  {!model && <Check size={15} aria-hidden="true" />}
                </button>}
                {models.map((entry) => <button type="button" role="menuitemradio" className="model-option" key={entry.id}
                  aria-checked={entry.id === model || entry.model === model}
                  title={entry.description || entry.displayName} disabled={changing}
                  onClick={() => void changeSetting(() => onModelChange(entry.model))}>
                  <span className="model-option-copy"><span>{modelDisplayName(models, entry.model)}</span>
                    {entry.description && <small>{entry.description}</small>}</span>
                  {(entry.id === model || entry.model === model) && <Check size={15} aria-hidden="true" />}
                </button>)}
              </> : <>
                {variant === 'home' && <button type="button" role="menuitemradio" className="model-option"
                  aria-checked={!effort} title="跟随当前项目在 Codex Desktop 中生效的推理强度。"
                  disabled={changing || desktopModelDefaultsLoading}
                  onClick={() => void changeSetting(() => onEffortChange(desktopModelDefaults?.reasoningEffort ?? ''))}>
                  <span className="model-option-copy"><span>跟随桌面</span>
                    <small>{desktopModelDefaultsLoading ? '正在读取实际强度…'
                      : desktopModelDefaults?.reasoningEffort
                        ? (effortLabel?.replace(/^跟随桌面 · /, '')
                          ?? reasoningOptionsForModel(modelInfo).find(entry => entry.value === desktopModelDefaults.reasoningEffort)?.label
                          ?? desktopModelDefaults.reasoningEffort)
                        : '由 Desktop 决定当前项目的默认推理强度'}</small></span>
                  {!effort && <Check size={15} aria-hidden="true" />}
                </button>}
                {effortOptions.map((option) => (
                  <button type="button" role="menuitemradio" className="model-option" key={option.value}
                    aria-checked={option.value === effort}
                    title={modelInfo?.supportedReasoningEfforts?.find(entry => entry.reasoningEffort === option.value)?.description ||
                      '推理强度影响模型思考深度、响应时间和用量。'} disabled={changing}
                    onClick={() => void changeSetting(() => onEffortChange(option.value))}>
                    <span>{option.label}</span>
                    {option.value === effort && <Check size={15} aria-hidden="true" />}
                  </button>))}
              </>}
            </div>}
            {activeMenu === 'settings' && <p className="settings-note model-menu-note">可用档位由当前模型决定。</p>}
            {activeMenu === 'effort' && <p className="settings-note model-menu-note">
              {modelInfo?.supportedReasoningEfforts?.length ? '推理强度影响思考深度、响应时间和用量。' : '当前模型未返回可用推理档位。'}
            </p>}
          </div>
        </>,
        document.body
      )}
      {problem && <div className="error-banner draft-error" role="alert">
        <span>{problem}</span>
        <button type="button" aria-label="关闭错误提示" onClick={() => owner.update(current => ({ ...current, problem: undefined }))}>
          <X size={14} />
        </button>
      </div>}
      {activeTurnId && onStop && hasComposerContent && (
        <div className="composer-running">
          <span>{queueMessages ? '将加入队列' : '引导当前任务'}</span>
          <button type="button" disabled={stopping} aria-label="停止任务" onClick={() => void stop()}>
            {stopping ? <LoaderCircle size={13} className="spin" /> : <Square size={10} fill="currentColor" />}
            停止任务
          </button>
        </div>
      )}
      {recoveryNotice && <div className="draft-recovery-notice" role="status">
        <span>{recoveryNotice}</span><button type="button" className="icon-button" title="关闭提示" aria-label="关闭草稿提示"
          onClick={() => owner.update(current => ({ ...current, recoveryNotice: undefined }))}><X size={13} /></button>
      </div>}
      <div className="composer">
        {(attachments.length > 0 || selectedSkills.length > 0) && <div className="composer-context-tray">
          {selectedSkills.map((skill) => <div className="composer-context-chip" key={skill.path}>
            <Sparkles size={14} /><span>{skill.interface?.displayName || skill.name}</span>
            <button type="button" aria-label={`移除技能 ${skill.name}`}
              onClick={() => setSelectedSkills((current) => current.filter((entry) => entry.path !== skill.path))}><X size={12} /></button>
          </div>)}
          {attachments.map((attachment) => attachment.kind === 'document' ? (
            <div className="composer-document" key={attachment.id}>
              <FileText size={18} aria-hidden="true" />
              <div className="composer-document-label">
                {attachment.path ? <PreviewLink href={attachment.path} title={attachment.name}>{attachment.name}</PreviewLink>
                  : <span title={attachment.name}>{attachment.name}</span>}
                <small role={attachment.status ? 'status' : undefined}>
                  {attachment.status === 'uploading' ? '正在上传' : attachment.status === 'failed'
                    ? attachment.error : attachment.size != null ? `${(attachment.size / 1024 / 1024).toFixed(1)} MB` : '文件'}
                </small>
              </div>
              {attachment.status === 'uploading' && <LoaderCircle size={15} className="spin" aria-hidden="true" />}
              {attachment.status === 'failed' && <button type="button" className="icon-button" title="重试上传"
                aria-label={`重试上传 ${attachment.name}`} onClick={() => void upload(attachment)}><RotateCw size={15} /></button>}
              <button type="button" className="icon-button" title="移除附件" aria-label={`移除 ${attachment.name}`}
                onClick={() => setAttachments(current => current.filter(entry => entry.id !== attachment.id))}><X size={15} /></button>
            </div>
          ) : attachment.status ? (
            <div className="composer-document" key={attachment.id}>
              <div className="composer-document-label">
                <span title={attachment.name}>{attachment.name}</span>
                <small role="status">{attachment.status === 'reading' ? '正在读取图片' : attachment.error}</small>
              </div>
              {attachment.status === 'reading' ? <LoaderCircle size={15} className="spin" /> :
                <button type="button" className="icon-button" aria-label={`重试读取 ${attachment.name}`} onClick={() => {
                  if (!attachment.file) return;
                  const next = { ...attachment, status: 'reading' as const };
                  setAttachments(current => current.map(entry => entry.id === next.id ? next : entry));
                  void readImage(next, attachment.file);
                }}><RotateCw size={15} /></button>}
              <button type="button" className="icon-button" aria-label={`移除 ${attachment.name}`}
                onClick={() => setAttachments(current => current.filter(entry => entry.id !== attachment.id))}><X size={15} /></button>
            </div>
          ) : <div className="composer-image" key={attachment.id}>
            <ImagePreview src={attachment.url} alt={attachment.name} />
            <button type="button" className="composer-image-remove" aria-label={`移除 ${attachment.name}`} title={`移除 ${attachment.name}`}
              onClick={() => setAttachments((current) => current.filter((image) => image.id !== attachment.id))}><X size={14} /></button>
          </div>)}
        </div>}
        <input type="file" data-file-input ref={fileRef} hidden multiple accept={`image/*,${documentAccept}`}
          onChange={(event) => void addFiles(event.target.files)} />
        <input type="file" data-folder-input hidden multiple accept={`image/*,${documentAccept}`}
          ref={input => {
            folderRef.current = input;
            if (input) {
              input.setAttribute('webkitdirectory', '');
              input.setAttribute('directory', '');
            }
          }}
          onChange={(event) => void addFiles(event.target.files)} />
        <label className="sr-only" htmlFor={controlId}>{temporary ? '侧边聊天消息' : variant === 'home' ? '输入任务内容' : '继续当前任务'}</label>
        <textarea id={controlId} ref={textareaRef} value={draft}
          role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={slashOpen}
          aria-controls={slashOpen ? slashId : undefined}
          aria-activedescendant={slashOpen && options[slashIndex] ? `${slashId}-${slashIndex}` : undefined}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onPaste={(event) => {
            if (sending || disabled) return;
            const files = event.clipboardData.files;
            if ([...files].some((file) => file.type.startsWith('image/') || isSupportedDocumentName(file.name))) {
              event.preventDefault(); void addFiles(files);
            }
          }}
          onChange={(event) => {
            updateDraft(event.target.value);
            setMenu(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing && !sending) {
              const prefix = ['/goal ', '请绘制：'].find(value => draftRef.current.startsWith(value));
              if (prefix) {
                event.preventDefault(); event.stopPropagation();
                updateDraft(draftRef.current.slice(prefix.length));
                setSlashDismissed(true);
                return;
              }
            }
            const action = composerKeyboardAction({
              layout,
              key: event.key,
              shiftKey: event.shiftKey,
              slashOpen,
              isComposing: event.nativeEvent.isComposing,
              keyCode: event.keyCode
            });
            if (action === 'none') return;
            if (action === 'submit') {
              event.preventDefault();
              void submit();
              return;
            }
            // Native textarea editing preserves composition, selection and undo/redo history.
            if (action === 'newline') return;
            if (action === 'complete-slash') {
              const option = options[slashIndex];
              if (!option || option.disabledReason || !slashQuery) return;
              const name = option.command ?? option.skill?.name;
              if (!name) return;
              const completion = `/${name} ${skillsOnly ? '' : slashQuery.argument}`;
              if (completion === draftRef.current) return;
              event.preventDefault();
              updateDraft(completion);
              return;
            }
            if (action === 'dismiss-slash') {
                event.preventDefault(); event.stopPropagation(); setSlashDismissed(true); return;
            }
            if (action === 'move-up' || action === 'move-down') {
              event.preventDefault();
              const enabled = options.map((option, index) => option.disabledReason ? -1 : index).filter((index) => index >= 0);
              const at = enabled.indexOf(slashIndex);
              setSlashIndex(enabled[(at + (action === 'move-down' ? 1 : -1) + enabled.length) % enabled.length] ?? 0);
              return;
            }
            if (action === 'choose-slash') {
              event.preventDefault();
              const option = options[slashIndex];
              if (option && !option.disabledReason) {
                void chooseSlash(option);
              }
            }
          }}
          placeholder={placeholder ?? (activeTurnId ? '补充要求' : variant === 'home' ? '有什么需要处理？' : '继续向 Codex 提问')}
          rows={1}
        />
        <div className="composer-toolbar">
          <div className="composer-toolbar-left">
            <button type="button" ref={addButtonRef} className="composer-circle-button composer-add"
              aria-label="添加文件和上下文" title="添加文件和上下文" aria-haspopup="menu"
              aria-expanded={menu === 'add'} disabled={sending || disabled}
              onClick={() => setMenu(current => current === 'add' ? null : 'add')}><Plus size={15} /></button>
            {mode === 'plan' && <button type="button" className="composer-plan" title="退出计划模式"
              aria-label="退出计划模式" disabled={sending || disabled || Boolean(activeTurnId)}
              onClick={() => void onCommand('plan', 'off').catch(onError)}><ListTodo size={14} /><span>计划</span><X size={12} /></button>}
            {variant === 'home' && (projects.length > 0 || Boolean(selectedProjectId)) && (
              <button type="button" ref={projectButtonRef} className="project-picker"
                aria-label="选择项目" aria-haspopup="menu" aria-expanded={menu === 'projects'}
                title={projects.find((project) => project.id === selectedProjectId)?.name ?? '选择项目'}
                onClick={() => setMenu((current) => current === 'projects' ? null : 'projects')}>
                <Folder size={15} aria-hidden="true" /><span className="sr-only">选择项目</span>
                <span className="project-picker-label">{projects.find((project) => project.id === selectedProjectId)?.name ?? '选择项目'}</span>
                <ChevronDown size={12} aria-hidden="true" />
              </button>
            )}
            <button type="button" ref={permissionButtonRef}
              className={`composer-permission${permissions === ':danger-full-access' ? ' composer-permission--full' : ''}`}
              aria-label={`访问权限：${permissionLabel(permissions)}`} title={permissionDescription(permissions)}
              aria-haspopup="menu" aria-expanded={menu === 'permissions'}
              disabled={disabled || permissionProfiles.length === 0}
              onClick={() => setMenu((current) => current === 'permissions' ? null : 'permissions')}>
              {permissions === ':read-only' ? <Eye size={15} /> : permissions === ':danger-full-access' ? <ShieldAlert size={15} /> : <ShieldCheck size={15} />}
              <span>{permissionLabel(permissions)}</span>
              <ChevronDown size={12} aria-hidden="true" />
            </button>
            <button type="button" className="composer-setting" ref={settingsButtonRef}
              aria-haspopup="menu" aria-expanded={settingsOpen}
              disabled={changing || models.length === 0 && variant !== 'home'}
              onClick={() => setMenu(settingsOpen ? null : 'settings')}
              aria-label={`${displayModel}，${displayEffort}${speed ? `，速度：${speedLabel}` : ''}`}
              title={`${modelInfo?.description || displayModel}\n推理强度：${displayEffort}；影响思考深度、响应时间和用量。`}>
              <span>{compactModel}</span>
              {speed?.choice === 'fast' && hasFast && <span className="composer-fast">Fast</span>}
              {compactEffort && <span className="composer-effort">{compactEffort}</span>}
              <ChevronDown size={13} aria-hidden="true" />
            </button>
          </div>
          <div className="composer-submit">
            {contextPercent !== null && <span className="context-usage" role="img" tabIndex={0}
              aria-label={`上下文已用 ${Math.round(contextPercent)}%`}
              title={`上下文已用 ${Math.round(contextPercent)}%\n${usedTokens?.toLocaleString()} / ${contextWindow?.toLocaleString()} tokens`}
              style={{ '--context-percent': contextPercent } as CSSProperties}>
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <circle className="context-usage-track" cx="6" cy="6" r="5" pathLength="100" />
                <circle className="context-usage-progress" cx="6" cy="6" r="5" pathLength="100" />
              </svg>
            </span>}
            <span className="composer-turn-slot" data-thread-navigation-slot={variant === 'thread' ? '' : undefined} />
            {activeTurnId && !hasComposerContent && (
              <button type="button" className="composer-stop" disabled={stopping} onClick={() => void stop()}
                aria-label="停止任务" title="停止任务">
                {stopping ? <LoaderCircle size={16} className="spin" /> : <Square size={13} fill="currentColor" />}
              </button>
            )}
            {(!activeTurnId || hasComposerContent) && (
              <button type="button" className="composer-send" disabled={(!draft.trim() && attachments.length === 0 && selectedSkills.length === 0) ||
                attachments.some(attachment => Boolean(attachment.status)) ||
                sending || disabled || changing}
                 onClick={() => void submit()} aria-label={activeTurnId ? queueMessages ? '加入队列' : '引导当前任务' : '发送任务'}
                 title={activeTurnId ? queueMessages ? '加入队列' : '引导当前任务' : '发送任务'}>
                {sending ? <LoaderCircle size={17} className="spin" /> : <ArrowUp size={18} />}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
