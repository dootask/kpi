import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as DooTaskTools from '@dootask/tools';
import { CopyButton, copyTextWithFeedback } from './components/CopyButton';
import {
  AlertCircleIcon,
  CheckIcon,
  CheckSquareIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  FilesIcon,
  FileTextIcon,
  FolderKanbanIcon,
  KeyIcon,
  LayoutGridIcon,
  McpLogoMark,
  MessageSquareIcon,
  SearchIcon,
  ShieldCheckIcon,
  SparklesIcon,
  XIcon,
} from './components/Icons';
import { connectHostLayout } from './hostLayout';

type ClientType =
  | 'claude-code'
  | 'cursor'
  | 'vscode'
  | 'windsurf'
  | 'claude-desktop'
  | 'codex'
  | 'kiro'
  | 'trae'
  | 'antigravity'
  | 'opencode'
  | 'other';

type ModuleKey =
  | 'search'
  | 'project'
  | 'task'
  | 'field'
  | 'dialog'
  | 'message'
  | 'file'
  | 'report'
  | 'app';

type ExampleCategoryKey = 'task' | 'project' | 'report' | 'team' | 'file' | 'app';

const MCP_MODULES: { key: ModuleKey; tools: number; labelZh: string; labelEn: string }[] = [
  { key: 'task', tools: 2, labelZh: '任务', labelEn: 'Tasks' },
  { key: 'project', tools: 2, labelZh: '项目/看板/标签', labelEn: 'Projects & Boards' },
  { key: 'field', tools: 2, labelZh: '自定义字段', labelEn: 'Custom Fields' },
  { key: 'search', tools: 2, labelZh: '全局搜索与用户', labelEn: 'Search & Users' },
  { key: 'dialog', tools: 2, labelZh: '对话与群组', labelEn: 'Dialogs & Groups' },
  { key: 'message', tools: 2, labelZh: '消息与待办', labelEn: 'Messages & Todos' },
  { key: 'file', tools: 1, labelZh: '文件', labelEn: 'Files' },
  { key: 'report', tools: 2, labelZh: '工作报告', labelEn: 'Work Reports' },
  { key: 'app', tools: 2, labelZh: '已安装应用', labelEn: 'Installed Apps' },
];

const ALL_MODULE_KEYS: ModuleKey[] = MCP_MODULES.map((m) => m.key);

/** 个人访问令牌前缀（工作台 设置 → 访问令牌） */
const TOKEN_PREFIX = 'dtp_';
const TOKEN_PLACEHOLDER = '<YOUR_TOKEN>';

const CLIENT_TABS: { key: ClientType; label: string; lang: 'bash' | 'json' | 'toml'; file?: string }[] = [
  { key: 'claude-code', label: 'Claude Code', lang: 'bash', file: 'Terminal CLI' },
  { key: 'cursor', label: 'Cursor', lang: 'json', file: '~/.cursor/mcp.json' },
  { key: 'vscode', label: 'VS Code', lang: 'json', file: 'settings.json' },
  { key: 'windsurf', label: 'Windsurf', lang: 'json', file: 'mcp_config.json' },
  { key: 'claude-desktop', label: 'Claude Desktop', lang: 'json', file: 'claude_desktop_config.json' },
  { key: 'codex', label: 'Codex', lang: 'toml', file: '~/.codex/config.toml' },
  { key: 'kiro', label: 'Kiro', lang: 'json', file: 'mcp.json' },
  { key: 'trae', label: 'Trae', lang: 'json', file: 'mcp.json' },
  { key: 'antigravity', label: 'Antigravity', lang: 'json', file: 'mcp_config.json' },
  { key: 'opencode', label: 'Opencode', lang: 'json', file: 'opencode.json' },
  { key: 'other', label: '', lang: 'json', file: 'mcp.json' },
];

function applyTheme(theme: string): void {
  const resolved = theme === 'dark' ? 'dark' : 'light';
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.classList.toggle('light', resolved === 'light');
  root.setAttribute('data-theme', resolved);
  root.style.colorScheme = resolved;
}

function readInitialLanguage(): string {
  const qp = new URLSearchParams(window.location.search).get('lang');
  if (qp) return qp;
  return navigator.language;
}

/**
 * 宿主环境同步：主题、语言、胶囊与安全区跟随宿主；
 * 独立浏览器访问时按 URL 参数（?theme= / ?lang= / ?embed=1）与系统偏好自适应。
 */
function useHost(): {
  isZh: boolean;
  hosted: boolean;
  toggleLanguage: () => void;
} {
  const [language, setLanguage] = useState(readInitialLanguage);
  const [hosted, setHosted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const offs: Array<() => void> = [];

    const qpTheme = new URLSearchParams(window.location.search).get('theme');
    if (!qpTheme || qpTheme === 'auto') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onMq = (e: MediaQueryListEvent) => applyTheme(e.matches ? 'dark' : 'light');
      mq.addEventListener('change', onMq);
      offs.push(() => mq.removeEventListener('change', onMq));
    }

    import('@dootask/tools')
      .then(async (tools: typeof DooTaskTools) => {
        if (cancelled || !(await tools.isHosted())) return;
        setHosted(true);
        const [theme, lang] = await Promise.all([
          tools.getTheme().catch(() => null),
          tools.getLanguage().catch(() => null),
        ]);
        if (cancelled) return;
        if (theme) applyTheme(theme);
        if (lang) setLanguage(lang);
        offs.push(
          tools.onThemeChange(applyTheme),
          tools.onLanguageChange(setLanguage),
          ...(await connectHostLayout(tools)),
        );
        if (cancelled) {
          for (const off of offs.splice(0)) off();
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      for (const off of offs) off();
    };
  }, []);

  const isZh = /^zh/i.test(language);

  useEffect(() => {
    document.documentElement.lang = isZh ? 'zh-CN' : 'en';
    document.title = isZh ? 'MCP 使用指南' : 'MCP Guide';
  }, [isZh]);

  const toggleLanguage = useCallback(() => {
    setLanguage((prev) => (/^zh/i.test(prev) ? 'en' : 'zh'));
  }, []);

  return { isZh, hosted, toggleLanguage };
}

export default function App() {
  const { isZh, hosted, toggleLanguage } = useHost();

  const strings = useMemo(
    () =>
      isZh
        ? {
            title: 'MCP 使用指南',
            ctaCopyConfig: '复制当前配置',
            ctaCopyShort: '复制',
            ctaCopied: '已复制',
            section1Title: '创建访问令牌',
            section1Desc:
              '在工作台打开「设置 → 访问令牌」，点击「新建令牌」，名称可填你的 AI 工具（如 Claude Desktop），创建后复制以 dtp_ 开头的令牌。',
            tokenLabel: '粘贴令牌后下方配置自动填入（仅本页生效，不保存不上传）',
            tokenApplied: '令牌已填入下方所有客户端配置，可直接复制使用。',
            tokenInvalid: '令牌应以 dtp_ 开头，请到「设置 → 访问令牌」复制完整令牌。',
            tokenNote: '访问令牌与你的帐号权限一致，请妥善保管；不再使用时可在「设置 → 访问令牌」随时删除。',
            tokenBadgeReady: '已填入令牌',
            showToken: '显示令牌',
            hideToken: '隐藏令牌',
            clearToken: '清空令牌',
            section2Title: '选择功能模块与服务器地址',
            section2Desc: '按需勾选功能模块可减少工具数量与上下文消耗，接入地址实时更新。',
            modulesSummary: (mods: number, tools: number) => `已启用 ${mods} 个模块 · 共 ${tools} 个工具`,
            toolsTag: (tools: number) => `${tools} 个工具`,
            selectAllModules: '恢复全选',
            copyAddress: '复制地址',
            section3Title: '客户端接入配置',
            section3Desc: '选择你的 AI 工具，复制对应配置并写入客户端设置即可生效。',
            copy: '复制',
            copyConfig: '复制配置',
            copied: '已复制',
            other: '其他',
            hintClaudeCode: '在终端运行以下命令：',
            hintCursor: '编辑配置文件：',
            hintVSCode: '编辑配置文件：',
            hintWindsurf: '编辑 MCP 配置文件：',
            hintClaudeDesktop: '编辑配置文件：',
            hintCodex: '编辑 TOML 配置文件：',
            hintKiro: '通过 Kiro > MCP Servers > Add 添加，或编辑配置文件：',
            hintTrae: '手动添加 JSON 配置：',
            hintAntigravity: '编辑 MCP 配置文件：',
            hintOpencode: '编辑配置文件中的 mcp 字段：',
            hintOther: '对于其他支持 MCP 的工具，只需在配置中添加以下信息：',
            examplesTitle: '使用示例',
            examplesSubtitle: '点击任意话术即可复制，直接向 AI 提问',
            examplesSearchPlaceholder: '搜索示例话术...',
            examplesAll: '全部场景',
            examplesEmptyTitle: '未找到匹配的示例话术',
            examplesEmptyDesc: '试试切换分类或清空搜索关键词。',
            examplesHint: '点击即可复制提示词',
            catTask: '任务管理',
            catProject: '项目与看板',
            catReport: '工作汇报',
            catTeam: '对话与待办',
            catFile: '文件与文档',
            catApp: '已安装应用',
            faqTitle: '常见问题',
            faqDesc: '接入及鉴权过程中的高频排查说明。',
            faq1Q: '提示缺少 Authorization 请求头怎么办？',
            faq1Prefix: '请确认客户端配置已正确设置请求头 ',
            faq1Suffix: '，并检查 Bearer 后是否保留了一个空格。',
            faq2Q: '提示令牌无效或已过期怎么办？',
            faq2: '请到工作台「设置 → 访问令牌」新建令牌，替换并更新客户端配置后重启或重载 MCP 服务。',
            faq3Q: 'AI 工具调用的权限范围是什么？',
            faq3: '所有操作权限与令牌所属帐号完全一致，请使用具备相应权限的帐号创建令牌。',
            refTitle: '通用连接参数速查',
            refDesc: '供任意支持 Streamable HTTP 的 MCP 客户端快速核对。',
            refColParam: '参数项',
            refColValue: '当前值',
            refColNote: '说明',
            refEndpoint: '服务端点 URL',
            refEndpointNote: '随上方勾选模块自动更新',
            refTransport: '传输协议',
            refTransportNote: '支持 HTTP / Streamable HTTP',
            refAuth: '认证请求头',
            refAuthNote: '需使用 dtp_ 开头的个人访问令牌',
            refModules: '已启用模块',
            refModulesNote: (tools: number) => `共暴露 ${tools} 个工具`,
          }
        : {
            title: 'MCP Guide',
            ctaCopyConfig: 'Copy Config',
            ctaCopyShort: 'Copy',
            ctaCopied: 'Copied',
            section1Title: 'Create an Access Token',
            section1Desc:
              'In your workspace, open Settings → Access tokens and click "New token". Name it after your AI tool (e.g. Claude Desktop), then copy the dtp_ token.',
            tokenLabel: 'Paste token to auto-fill configs below (used locally on this page only, never saved)',
            tokenApplied: 'Token applied to all client configurations below.',
            tokenInvalid: 'The token should start with dtp_. Copy it from Settings → Access tokens.',
            tokenNote: 'The access token shares your account permissions. Keep it safe and revoke it in Settings → Access tokens when unused.',
            tokenBadgeReady: 'Token Ready',
            showToken: 'Show token',
            hideToken: 'Hide token',
            clearToken: 'Clear token',
            section2Title: 'Modules & Server URL',
            section2Desc: 'Pick specific modules to keep tool context lightweight. Endpoint updates live.',
            modulesSummary: (mods: number, tools: number) => `${mods} modules · ${tools} tools enabled`,
            toolsTag: (tools: number) => `${tools} tools`,
            selectAllModules: 'Select all',
            copyAddress: 'Copy URL',
            section3Title: 'Client Configuration',
            section3Desc: 'Choose your AI tool and copy the ready-to-use configuration.',
            copy: 'Copy',
            copyConfig: 'Copy Config',
            copied: 'Copied',
            other: 'Other',
            hintClaudeCode: 'Run the following command in terminal:',
            hintCursor: 'Edit config file:',
            hintVSCode: 'Edit config file:',
            hintWindsurf: 'Edit MCP config file:',
            hintClaudeDesktop: 'Edit config file:',
            hintCodex: 'Edit TOML config file:',
            hintKiro: 'Add via Kiro > MCP Servers > Add, or edit config file:',
            hintTrae: 'Manually add JSON configuration:',
            hintAntigravity: 'Edit MCP config file:',
            hintOpencode: 'Edit the mcp field in config file:',
            hintOther: 'For other MCP-compatible tools, simply add the following info:',
            examplesTitle: 'Usage Examples',
            examplesSubtitle: 'Click any prompt to copy and try with your AI tool',
            examplesSearchPlaceholder: 'Search prompt examples...',
            examplesAll: 'All',
            examplesEmptyTitle: 'No matching examples',
            examplesEmptyDesc: 'Try switching category or clearing your search.',
            examplesHint: 'Click to copy prompt',
            catTask: 'Task Management',
            catProject: 'Projects & Boards',
            catReport: 'Work Reports',
            catTeam: 'Dialogs & Todos',
            catFile: 'Files & Docs',
            catApp: 'Installed Apps',
            faqTitle: 'FAQ',
            faqDesc: 'Common troubleshooting for setup and authentication.',
            faq1Q: 'What if a missing Authorization header error occurs?',
            faq1Prefix: 'Ensure your client sets the header ',
            faq1Suffix: ' with a single space after Bearer.',
            faq2Q: 'What if the token is reported invalid or expired?',
            faq2: 'Create a new token in Settings → Access tokens, update your client config, and reconnect.',
            faq3Q: 'What permissions does the AI tool have?',
            faq3: "All operations use the permissions of the token's account. Create the token with an account that has the required access.",
            refTitle: 'Connection Quick Reference',
            refDesc: 'Quick summary for any Streamable HTTP MCP client.',
            refColParam: 'Parameter',
            refColValue: 'Value',
            refColNote: 'Notes',
            refEndpoint: 'Endpoint URL',
            refEndpointNote: 'Updates automatically with selected modules',
            refTransport: 'Transport',
            refTransportNote: 'HTTP / Streamable HTTP',
            refAuth: 'Auth Header',
            refAuthNote: 'Requires personal access token (dtp_...)',
            refModules: 'Active Modules',
            refModulesNote: (tools: number) => `${tools} tools exposed`,
          },
    [isZh],
  );

  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [activeClient, setActiveClient] = useState<ClientType>('claude-code');
  const [selectedModules, setSelectedModules] = useState<ModuleKey[]>(ALL_MODULE_KEYS);

  const [exampleCategory, setExampleCategory] = useState<'all' | ExampleCategoryKey>('all');
  const [exampleQuery, setExampleQuery] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState<string | null>(null);
  const copiedPromptTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedPromptTimer.current !== null) {
        window.clearTimeout(copiedPromptTimer.current);
      }
    };
  }, []);

  const pasted = tokenInput.trim();
  const hasValidToken = pasted.startsWith(TOKEN_PREFIX);
  const configToken = hasValidToken ? pasted : TOKEN_PLACEHOLDER;
  const tokenInvalid = pasted !== '' && !hasValidToken;

  const isAllModules = selectedModules.length === ALL_MODULE_KEYS.length;
  const enabledToolCount = useMemo(
    () =>
      MCP_MODULES.filter((m) => selectedModules.includes(m.key)).reduce(
        (sum, m) => sum + m.tools,
        0,
      ),
    [selectedModules],
  );

  const toggleModule = (key: ModuleKey) => {
    setSelectedModules((prev) => {
      if (prev.includes(key)) {
        if (prev.length <= 1) return prev;
        return prev.filter((item) => item !== key);
      }
      return ALL_MODULE_KEYS.filter((item) => item === key || prev.includes(item));
    });
  };

  const mcpUrl = useMemo(() => {
    const url = new URL('/apps/mcp_server/mcp', window.location.href);
    url.hash = '';
    if (!isAllModules) {
      url.searchParams.set('modules', selectedModules.join(','));
    }
    return url.toString().replace(/\/$/, '');
  }, [isAllModules, selectedModules]);

  const configs = useMemo(() => {
    const token = configToken;

    return {
      'claude-code': `claude mcp add --transport http workspace ${mcpUrl} --header "Authorization: Bearer ${token}"`,

      cursor: JSON.stringify(
        {
          mcpServers: {
            workspace: {
              url: mcpUrl,
              headers: { Authorization: `Bearer ${token}` },
            },
          },
        },
        null,
        2,
      ),

      vscode: JSON.stringify(
        {
          mcp: {
            servers: {
              workspace: {
                type: 'http',
                url: mcpUrl,
                headers: { Authorization: `Bearer ${token}` },
              },
            },
          },
        },
        null,
        2,
      ),

      windsurf: JSON.stringify(
        {
          mcpServers: {
            workspace: {
              serverUrl: mcpUrl,
              headers: { Authorization: `Bearer ${token}` },
            },
          },
        },
        null,
        2,
      ),

      'claude-desktop': JSON.stringify(
        {
          mcpServers: {
            workspace: {
              type: 'streamable-http',
              url: mcpUrl,
              headers: { Authorization: `Bearer ${token}` },
            },
          },
        },
        null,
        2,
      ),

      codex: `[mcp_servers.workspace]\nurl = "${mcpUrl}"\nhttp_headers = { "Authorization" = "Bearer ${token}" }`,

      kiro: JSON.stringify(
        {
          mcpServers: {
            workspace: {
              type: 'streamable-http',
              url: mcpUrl,
              headers: { Authorization: `Bearer ${token}` },
            },
          },
        },
        null,
        2,
      ),

      trae: JSON.stringify(
        {
          mcpServers: {
            workspace: {
              url: mcpUrl,
              headers: { Authorization: `Bearer ${token}` },
            },
          },
        },
        null,
        2,
      ),

      antigravity: JSON.stringify(
        {
          mcpServers: {
            workspace: {
              serverUrl: mcpUrl,
              headers: { Authorization: `Bearer ${token}` },
            },
          },
        },
        null,
        2,
      ),

      opencode: JSON.stringify(
        {
          mcp: {
            workspace: {
              type: 'remote',
              url: mcpUrl,
              headers: { Authorization: `Bearer ${token}` },
              enabled: true,
            },
          },
        },
        null,
        2,
      ),

      other: JSON.stringify(
        {
          mcpServers: {
            workspace: {
              url: mcpUrl,
              headers: { Authorization: `Bearer ${token}` },
            },
          },
        },
        null,
        2,
      ),
    };
  }, [configToken, mcpUrl]);

  const clientHints: Record<ClientType, { hint: string; path?: string }> = useMemo(
    () => ({
      'claude-code': { hint: strings.hintClaudeCode },
      cursor: { hint: strings.hintCursor, path: '~/.cursor/mcp.json' },
      vscode: { hint: strings.hintVSCode, path: 'settings.json' },
      windsurf: { hint: strings.hintWindsurf },
      'claude-desktop': { hint: strings.hintClaudeDesktop },
      codex: { hint: strings.hintCodex, path: '~/.codex/config.toml' },
      kiro: { hint: strings.hintKiro },
      trae: { hint: strings.hintTrae },
      antigravity: { hint: strings.hintAntigravity },
      opencode: { hint: strings.hintOpencode },
      other: { hint: strings.hintOther },
    }),
    [strings],
  );

  const usageExamples = useMemo<
    Array<{
      key: ExampleCategoryKey;
      category: string;
      tone: 'primary' | 'info' | 'warning' | 'accent';
      items: string[];
    }>
  >(
    () =>
      isZh
        ? [
            {
              key: 'task',
              category: strings.catTask,
              tone: 'primary',
              items: [
                '我今天有哪些未完成的任务？',
                '创建一个任务：设计用户中心页面，并添加子任务',
                '把任务"修复登录bug"移到「待测试」列并推进工作流状态',
                '查询客户等级为 VIP 且预估工时大于 8 小时的任务',
              ],
            },
            {
              key: 'project',
              category: strings.catProject,
              tone: 'info',
              items: [
                '我参与了哪些项目？电商项目目前进展如何？',
                '帮我在电商项目里新建一个「待验收」看板列',
                '给项目添加一个红色标签「紧急」',
                '查看项目的工作流状态和成员列表',
              ],
            },
            {
              key: 'report',
              category: strings.catReport,
              tone: 'warning',
              items: [
                '根据我本周完成的任务，自动生成并提交周报',
                '我还有几份未读的工作报告？帮我总结重点',
                '把本周周报分享到「研发周会」群里',
                '张三上个月的周报情况怎么样？',
              ],
            },
            {
              key: 'team',
              category: strings.catTeam,
              tone: 'accent',
              items: [
                '查看我所有未完成的消息待办和未读对话',
                '私聊发消息给张三：明天会议改到下午3点',
                '搜索关于"接口设计"的聊天记录，并把关键消息标为待办',
                '新建一个「v2.0 发布」讨论群，拉张三和李四进群',
              ],
            },
            {
              key: 'file',
              category: strings.catFile,
              tone: 'info',
              items: [
                '帮我找一下最新的需求文档',
                '先看这份需求文档的目录大纲，再总结核心改动',
                '我的文件列表有哪些？这个任务有哪些附件？',
                '帮我新建一份「Q4 迭代评审纪要」文档并整理要点',
              ],
            },
            {
              key: 'app',
              category: strings.catApp,
              tone: 'primary',
              items: [
                '查一下当前系统装了哪些支持 AI 调用的应用',
                '看看我有哪些待审批的单子，帮我总结一下',
                '查一下今天下午 3 点哪些会议室空闲',
                '帮我查一下最近更新的客户商机和跟进记录',
              ],
            },
          ]
        : [
            {
              key: 'task',
              category: strings.catTask,
              tone: 'primary',
              items: [
                'What uncompleted tasks do I have today?',
                'Create a task "Design user center" and add subtasks',
                'Move "Fix login bug" to the "QA" column and advance its workflow state',
                'Find VIP tasks with estimated hours greater than 8',
              ],
            },
            {
              key: 'project',
              category: strings.catProject,
              tone: 'info',
              items: [
                'What projects am I in, and how is the e-commerce project progressing?',
                'Create a new "Ready for Review" kanban column in the e-commerce project',
                'Add a red "Urgent" tag to the project',
                'List project workflow states and team members',
              ],
            },
            {
              key: 'report',
              category: strings.catReport,
              tone: 'warning',
              items: [
                'Generate and submit my weekly report from completed tasks',
                'How many unread work reports do I have? Summarize them',
                'Share this week’s report to the "Engineering Sync" group',
                "How were Zhang San's weekly reports last month?",
              ],
            },
            {
              key: 'team',
              category: strings.catTeam,
              tone: 'accent',
              items: [
                'Show all my unfinished message todos and unread dialogs',
                'Send a direct message to Zhang San: meeting moved to 3 PM tomorrow',
                'Search chat history for "API design" and mark the key message as a todo',
                'Create a "v2.0 Release" group chat and add Zhang San and Li Si',
              ],
            },
            {
              key: 'file',
              category: strings.catFile,
              tone: 'info',
              items: [
                'Find the latest requirements document',
                'Inspect the document outline first, then summarize key changes',
                'List my files and check attachments on this task',
                'Create a "Q4 Sprint Review Notes" document and outline key takeaways',
              ],
            },
            {
              key: 'app',
              category: strings.catApp,
              tone: 'primary',
              items: [
                'List all installed workspace apps available to AI',
                'Show my pending approval requests and summarize them',
                'Check which meeting rooms are free at 3 PM today',
                'Summarize recently updated CRM opportunities and follow-ups',
              ],
            },
          ],
    [isZh, strings],
  );

  const filteredExamples = useMemo(() => {
    const q = exampleQuery.trim().toLowerCase();
    return usageExamples
      .filter((group) => exampleCategory === 'all' || group.key === exampleCategory)
      .map((group) => {
        if (!q) return group;
        const catMatches = group.category.toLowerCase().includes(q);
        const matchedItems = catMatches
          ? group.items
          : group.items.filter((it) => it.toLowerCase().includes(q));
        return { ...group, items: matchedItems };
      })
      .filter((group) => group.items.length > 0);
  }, [usageExamples, exampleCategory, exampleQuery]);

  const totalExampleCount = useMemo(
    () => usageExamples.reduce((sum, g) => sum + g.items.length, 0),
    [usageExamples],
  );

  const clientTabs = useMemo(
    () =>
      CLIENT_TABS.map((tab) =>
        tab.key === 'other' ? { ...tab, label: strings.other } : tab,
      ),
    [strings.other],
  );

  const activeClientMeta = useMemo(
    () => clientTabs.find((tab) => tab.key === activeClient) ?? clientTabs[0],
    [clientTabs, activeClient],
  );

  const handleCopyPrompt = async (prompt: string) => {
    const ok = await copyTextWithFeedback(prompt, isZh);
    if (ok) {
      setCopiedPrompt(prompt);
      if (copiedPromptTimer.current !== null) {
        window.clearTimeout(copiedPromptTimer.current);
      }
      copiedPromptTimer.current = window.setTimeout(() => {
        setCopiedPrompt(null);
      }, 1600);
    }
  };

  const renderCategoryIcon = (key: ExampleCategoryKey) => {
    switch (key) {
      case 'task':
        return <CheckSquareIcon width={15} height={15} />;
      case 'project':
        return <FolderKanbanIcon width={15} height={15} />;
      case 'report':
        return <FileTextIcon width={15} height={15} />;
      case 'team':
        return <MessageSquareIcon width={15} height={15} />;
      case 'file':
        return <FilesIcon width={15} height={15} />;
      case 'app':
        return <LayoutGridIcon width={15} height={15} />;
    }
  };

  return (
    <div className="mcp-shell">
      {/* 通透无底边顶栏：28×28 科技紫蓝 #6366F1 应用图标盒 + 15px 标题 + 右侧绿色胶囊主 CTA */}
      <header className="mcp-header">
        <div className="mcp-header__left">
          <div className="mcp-brand">
            <span className="mcp-app-icon" aria-hidden="true">
              <McpLogoMark />
            </span>
            <h1 className="mcp-app-title">{strings.title}</h1>
          </div>
        </div>

        <div className="mcp-header__actions">
          {!hosted && (
            <button
              type="button"
              onClick={toggleLanguage}
              className="mcp-lang-btn"
              title={isZh ? 'Switch to English' : '切换为中文'}
            >
              {isZh ? 'EN' : '中'}
            </button>
          )}
          <CopyButton
            value={configs[activeClient]}
            label={strings.ctaCopyConfig}
            shortLabel={strings.ctaCopyShort}
            copiedLabel={strings.ctaCopied}
            variant="primary"
            size="cta"
            isZh={isZh}
          />
        </div>
      </header>

      {/* 清爽易读的全宽垂直阅读流 */}
      <main className="mcp-main">
        <div className="mcp-page">
          {/* 顶部两步区：Step 1 + Step 2 在 >=1024px 1:1 自然并排，窄屏垂直顺序 */}
          <div className="mcp-top-steps-grid">
            {/* Step 1: Access Token */}
            <section className="mcp-card">
              <div className="mcp-card__head">
                <div className="mcp-card__title-group">
                  <span className="mcp-step-num rounded-full leading-none tabular-nums">
                    <span>1</span>
                  </span>
                  <div>
                    <h2 className="mcp-card__title">{strings.section1Title}</h2>
                    <p className="mcp-card__desc">{strings.section1Desc}</p>
                  </div>
                </div>
              </div>

              <label htmlFor="mcp-token-input" className="mcp-field-label">
                {strings.tokenLabel}
              </label>

              <div className="mcp-input-wrap">
                <span className="mcp-input-icon-left">
                  <KeyIcon width={15} height={15} />
                </span>
                <input
                  id="mcp-token-input"
                  type={showToken ? 'text' : 'password'}
                  value={tokenInput}
                  placeholder="dtp_..."
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setTokenInput(event.target.value)}
                  className={`mcp-input ${tokenInvalid ? 'is-error' : ''}`}
                />
                <div className="mcp-input-actions">
                  {tokenInput && (
                    <button
                      type="button"
                      onClick={() => setTokenInput('')}
                      className="mcp-icon-btn"
                      aria-label={strings.clearToken}
                      title={strings.clearToken}
                    >
                      <XIcon width={14} height={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowToken((v) => !v)}
                    className="mcp-icon-btn"
                    aria-label={showToken ? strings.hideToken : strings.showToken}
                    title={showToken ? strings.hideToken : strings.showToken}
                  >
                    {showToken ? (
                      <EyeOffIcon width={15} height={15} />
                    ) : (
                      <EyeIcon width={15} height={15} />
                    )}
                  </button>
                </div>
              </div>

              <div className="mcp-card__footer-push">
                {tokenInvalid ? (
                  <div className="mcp-status-banner mcp-status-banner--danger" role="alert">
                    <AlertCircleIcon width={14} height={14} className="mcp-status-banner__icon" />
                    <span>{strings.tokenInvalid}</span>
                  </div>
                ) : hasValidToken ? (
                  <div className="mcp-status-banner mcp-status-banner--success">
                    <ShieldCheckIcon width={14} height={14} className="mcp-status-banner__icon" />
                    <span>{strings.tokenApplied}</span>
                  </div>
                ) : (
                  <div className="mcp-status-banner mcp-status-banner--neutral">
                    <ShieldCheckIcon width={14} height={14} className="mcp-status-banner__icon" />
                    <span>{strings.tokenNote}</span>
                  </div>
                )}
              </div>
            </section>

            {/* Step 2: Modules & MCP Server URL */}
            <section className="mcp-card">
              <div className="mcp-card__head">
                <div className="mcp-card__title-group">
                  <span className="mcp-step-num rounded-full leading-none tabular-nums">
                    <span>2</span>
                  </span>
                  <div>
                    <h2 className="mcp-card__title">{strings.section2Title}</h2>
                    <p className="mcp-card__desc">{strings.section2Desc}</p>
                  </div>
                </div>
              </div>

              <div className="mcp-module-chips" role="group" aria-label={strings.section2Title}>
                {MCP_MODULES.map((mod) => {
                  const active = selectedModules.includes(mod.key);
                  return (
                    <button
                      key={mod.key}
                      type="button"
                      aria-pressed={active}
                      className={`mcp-chip ${active ? 'is-active' : ''}`}
                      onClick={() => toggleModule(mod.key)}
                    >
                      <span>{isZh ? mod.labelZh : mod.labelEn}</span>
                      <span className="mcp-chip__count rounded-full leading-none tabular-nums">
                        <span>{mod.tools}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mcp-card__footer-push">
                <div className="mcp-module-meta">
                  <span>{strings.modulesSummary(selectedModules.length, enabledToolCount)}</span>
                  {!isAllModules && (
                    <button
                      type="button"
                      className="mcp-link-btn"
                      onClick={() => setSelectedModules(ALL_MODULE_KEYS)}
                    >
                      {strings.selectAllModules}
                    </button>
                  )}
                </div>

                <div className="mcp-url-box">
                  <code className="mcp-url-box__code">{mcpUrl}</code>
                  <CopyButton
                    value={mcpUrl}
                    label={strings.copyAddress}
                    copiedLabel={strings.copied}
                    variant="soft"
                    size="sm"
                    isZh={isZh}
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Step 3: 独占整行 100% 全宽（11 个客户端 Tab 完整展示，代码块高度自适应） */}
          <section className="mcp-card">
            <div className="mcp-card__head">
              <div className="mcp-card__title-group">
                <span className="mcp-step-num rounded-full leading-none tabular-nums">
                  <span>3</span>
                </span>
                <div>
                  <h2 className="mcp-card__title">{strings.section3Title}</h2>
                  <p className="mcp-card__desc">{strings.section3Desc}</p>
                </div>
              </div>

              <div className="mcp-card__meta-tags">
                {hasValidToken && (
                  <span className="mcp-pill-tag mcp-pill-tag--primary">
                    <CheckIcon width={12} height={12} />
                    {strings.tokenBadgeReady}
                  </span>
                )}
                <span className="mcp-pill-tag mcp-pill-tag--muted">
                  {strings.toolsTag(enabledToolCount)}
                </span>
              </div>
            </div>

            <div className="mcp-client-track-wrap">
              <div className="mcp-client-track" role="tablist" aria-label={strings.section3Title}>
                {clientTabs.map((tab) => {
                  const active = activeClient === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`mcp-client-tab ${active ? 'is-active' : ''}`}
                      onClick={() => setActiveClient(tab.key)}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mcp-config-meta">
              <p className="mcp-config-hint">
                {clientHints[activeClient].hint}
                {clientHints[activeClient].path && (
                  <code className="mcp-inline-code">{clientHints[activeClient].path}</code>
                )}
              </p>

              {activeClient === 'claude-desktop' && (
                <div className="mcp-config-paths">
                  <span className="mcp-path-pill">
                    macOS: ~/Library/Application Support/Claude/claude_desktop_config.json
                  </span>
                  <span className="mcp-path-pill">
                    Windows: %APPDATA%\Claude\claude_desktop_config.json
                  </span>
                </div>
              )}
            </div>

            <div className="mcp-code-block">
              <div className="mcp-code-block__bar">
                <div className="mcp-code-block__meta">
                  <span className="mcp-code-lang">{activeClientMeta.lang}</span>
                  {activeClientMeta.file && (
                    <span className="mcp-code-filename">{activeClientMeta.file}</span>
                  )}
                </div>
                <CopyButton
                  value={configs[activeClient]}
                  label={strings.copyConfig}
                  copiedLabel={strings.copied}
                  variant="soft"
                  size="sm"
                  isZh={isZh}
                />
              </div>
              <pre className="mcp-code-pre">
                <code>{configs[activeClient]}</code>
              </pre>
            </div>
          </section>

          {/* 使用示例区：清爽标题 + 轻量分类胶囊 + 舒适留白 2 列（宽屏 >=1280px 3 列） */}
          <section className="mcp-examples-section" aria-label={strings.examplesTitle}>
            <div className="mcp-section-bar">
              <div className="mcp-section-bar__top">
                <div className="mcp-section-heading">
                  <h2 className="mcp-section-heading__title">{strings.examplesTitle}</h2>
                  <span className="mcp-badge mcp-badge--primary rounded-full leading-none tabular-nums">
                    <span>{totalExampleCount}</span>
                  </span>
                  <span className="mcp-section-heading__sub">{strings.examplesSubtitle}</span>
                </div>

                <div className="mcp-search-wrap">
                  <span className="mcp-input-icon-left">
                    <SearchIcon width={14} height={14} />
                  </span>
                  <input
                    type="text"
                    value={exampleQuery}
                    onChange={(e) => setExampleQuery(e.target.value)}
                    placeholder={strings.examplesSearchPlaceholder}
                    className="mcp-search-input"
                  />
                  {exampleQuery && (
                    <button
                      type="button"
                      onClick={() => setExampleQuery('')}
                      className="mcp-icon-btn mcp-search-clear"
                      aria-label="Clear search"
                    >
                      <XIcon width={13} height={13} />
                    </button>
                  )}
                </div>
              </div>

              <div className="mcp-filter-pills">
                <button
                  type="button"
                  onClick={() => setExampleCategory('all')}
                  className={`mcp-chip mcp-chip--surface ${exampleCategory === 'all' ? 'is-active' : ''}`}
                >
                  {strings.examplesAll}
                </button>
                {usageExamples.map((group) => (
                  <button
                    key={group.key}
                    type="button"
                    onClick={() => setExampleCategory(group.key)}
                    className={`mcp-chip mcp-chip--surface ${exampleCategory === group.key ? 'is-active' : ''}`}
                  >
                    {group.category}
                  </button>
                ))}
              </div>
            </div>

            {filteredExamples.length === 0 ? (
              <div className="mcp-empty-card">
                <SparklesIcon width={26} height={26} />
                <div className="mcp-empty-card__title">{strings.examplesEmptyTitle}</div>
                <p className="mcp-empty-card__desc">{strings.examplesEmptyDesc}</p>
              </div>
            ) : (
              <div className="mcp-examples-grid">
                {filteredExamples.map((group) => (
                  <div key={group.key} className="mcp-example-card">
                    <div className="mcp-example-card__head">
                      <div className="mcp-example-card__title-wrap">
                        <span className={`mcp-cat-icon mcp-cat-icon--${group.tone}`}>
                          {renderCategoryIcon(group.key)}
                        </span>
                        <h3 className="mcp-example-card__title">{group.category}</h3>
                      </div>
                      <span className="mcp-badge mcp-badge--muted rounded-full leading-none tabular-nums">
                        <span>{group.items.length}</span>
                      </span>
                    </div>

                    <ul className="mcp-prompt-list">
                      {group.items.map((prompt) => {
                        const isCopied = copiedPrompt === prompt;
                        return (
                          <li key={prompt}>
                            <button
                              type="button"
                              onClick={() => handleCopyPrompt(prompt)}
                              className={`mcp-prompt-btn ${isCopied ? 'is-copied' : ''}`}
                              title={strings.examplesHint}
                            >
                              <span className="mcp-prompt-btn__dot" aria-hidden="true" />
                              <span className="mcp-prompt-btn__text">{prompt}</span>
                              <span className="mcp-prompt-btn__icon">
                                {isCopied ? (
                                  <CheckIcon width={14} height={14} />
                                ) : (
                                  <CopyIcon width={14} height={14} />
                                )}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 底部双列区：常见问题 + 通用连接参数速查 */}
          <div className="mcp-faq-grid">
            <section className="mcp-faq-list" aria-label={strings.faqTitle}>
              <div className="mcp-panel-head">
                <h2 className="mcp-card__title">{strings.faqTitle}</h2>
                <p className="mcp-card__desc">{strings.faqDesc}</p>
              </div>

              <div className="mcp-faq-item">
                <span className="mcp-faq-index rounded-full leading-none tabular-nums">
                  <span>01</span>
                </span>
                <div className="mcp-faq-content">
                  <h3 className="mcp-faq-q">{strings.faq1Q}</h3>
                  <p className="mcp-faq-a">
                    {strings.faq1Prefix}
                    <code className="mcp-inline-code">Authorization: Bearer {'<Token>'}</code>
                    {strings.faq1Suffix}
                  </p>
                </div>
              </div>

              <div className="mcp-faq-item">
                <span className="mcp-faq-index rounded-full leading-none tabular-nums">
                  <span>02</span>
                </span>
                <div className="mcp-faq-content">
                  <h3 className="mcp-faq-q">{strings.faq2Q}</h3>
                  <p className="mcp-faq-a">{strings.faq2}</p>
                </div>
              </div>

              <div className="mcp-faq-item">
                <span className="mcp-faq-index rounded-full leading-none tabular-nums">
                  <span>03</span>
                </span>
                <div className="mcp-faq-content">
                  <h3 className="mcp-faq-q">{strings.faq3Q}</h3>
                  <p className="mcp-faq-a">{strings.faq3}</p>
                </div>
              </div>
            </section>

            <section className="mcp-table-card" aria-label={strings.refTitle}>
              <div className="mcp-panel-head">
                <h2 className="mcp-card__title">{strings.refTitle}</h2>
                <p className="mcp-card__desc">{strings.refDesc}</p>
              </div>
              <div className="mcp-table-scroll">
                <table className="mcp-table">
                  <thead>
                    <tr>
                      <th>{strings.refColParam}</th>
                      <th>{strings.refColValue}</th>
                      <th>{strings.refColNote}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="mcp-table__key">{strings.refEndpoint}</td>
                      <td className="mcp-table__val">{mcpUrl}</td>
                      <td>{strings.refEndpointNote}</td>
                    </tr>
                    <tr>
                      <td className="mcp-table__key">{strings.refTransport}</td>
                      <td className="mcp-table__val">streamable-http</td>
                      <td>{strings.refTransportNote}</td>
                    </tr>
                    <tr>
                      <td className="mcp-table__key">{strings.refAuth}</td>
                      <td className="mcp-table__val">
                        Authorization: Bearer {hasValidToken ? 'dtp_••••••••' : TOKEN_PLACEHOLDER}
                      </td>
                      <td>{strings.refAuthNote}</td>
                    </tr>
                    <tr>
                      <td className="mcp-table__key">{strings.refModules}</td>
                      <td className="mcp-table__val">
                        {isAllModules ? 'all' : selectedModules.join(', ')}
                      </td>
                      <td>{strings.refModulesNote(enabledToolCount)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
