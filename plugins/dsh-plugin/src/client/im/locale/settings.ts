/**
 * Chinese strings for the members, search, settings and creation areas.
 *
 * Merge-only fragment: the English source text stays the key, so the UI is
 * already correct in English before this dictionary loads. Keys shared with the
 * shell fragment are intentionally not repeated here.
 * @module
 */

export const IM_SETTINGS_ZH: Record<string, string> = {
  // -- Members tab ---------------------------------------------------------
  'Quick actions': '快捷操作',
  'Bring people together around a topic': '围绕一个话题把大家聚在一起',
  'Broadcast updates to subscribers': '向订阅者广播更新',
  'Group several chats under one hub': '把多个会话归入一个枢纽',
  'No saved messages yet': '还没有收藏消息',
  'Forward a message to Saved Messages and it will appear here.':
    '把消息转发到收藏夹后会显示在这里。',
  'No nodes configured': '未配置节点',
  'Refresh to load the capability plane.': '刷新以加载能力平面。',
  'Nodes are reported by the capability plane, not by the community payload.':
    '节点信息来自能力平面，而不是社区载荷。',
  Discover: '发现',
  Endpoint: '端点',
  'Node id': '节点 id',
  Status: '状态',
  'Last error': '最近错误',

  // -- Global search --------------------------------------------------------
  All: '全部',
  Messages: '消息',
  Media: '媒体',
  Files: '文件',
  Links: '链接',
  Music: '音乐',
  Voice: '语音',
  'Search filters': '搜索筛选',
  'Recent searches': '最近搜索',
  'No recent searches yet.': '还没有搜索记录。',
  'Search tips': '搜索提示',
  'Search by name, @username or message text': '按名字、@用户名或消息内容搜索',
  'Filter results to media, files, links or voice': '把结果筛选为媒体、文件、链接或语音',
  'Results jump straight to the message in its chat': '结果会直接跳到会话中的那条消息',
  'No results': '没有结果',
  'Nothing matches {query}.': '没有匹配“{query}”的内容。',

  // -- Settings root --------------------------------------------------------
  Settings: '设置',
  Account: '账号',
  'Edit profile': '编辑资料',
  'Profile photo and passkeys': '头像和通行密钥',
  Devices: '设备',
  'This DSH session': '当前 DSH 会话',
  'Notifications and sounds': '通知和声音',
  'Privacy and security': '隐私和安全',
  'Data and storage': '数据和存储',
  Appearance: '外观',
  'Chat folders': '聊天文件夹',
  'Stickers and emoji': '贴纸和表情',
  About: '关于',
  Language: '语言',
  'Chat text size and wallpaper': '聊天字号和背景',

  // -- Profile and account --------------------------------------------------
  'Public profile': '公开资料',
  'Avatar colour': '头像颜色',
  'Choose and crop a photo': '选择图片并裁剪头像',
  'Choose photo': '选择图片',
  'Save photo': '保存头像',
  'Crop preview': '裁剪预览',
  'Sample avatar crop': '示例头像裁剪',
  Zoom: '缩放',
  'Try cropping the sample image. Choosing and saving a photo are unavailable in this example.':
    '可以缩放示例图查看裁剪效果。选择图片和保存头像将在后续开放。',
  Passkeys: '通行密钥',
  'Create or recover a passkey': '创建或恢复通行密钥',
  'Passkey setup': '通行密钥配置',
  Authenticator: 'Authenticator 验证器',
  'Chrome Password Manager': 'Chrome 密码管理器',
  'Edge Password Manager': 'Edge 密码管理器',
  'Save passkey to': '保存通行密钥到',
  'Use a passkey from': '从哪里恢复通行密钥',
  'Create passkey': '创建通行密钥',
  'Set up': '创建',
  'Recover passkey': '恢复通行密钥',
  Recover: '恢复',
  'Passkeys are used to sign in. Creation and recovery are shown here as an example.':
    '通行密钥用于登录。此页展示创建和恢复流程，实际操作将在后续开放。',
  'Choose where to save your new passkey. Then confirm the request on your device.':
    '选择保存通行密钥的验证器或密码管理器，再在设备上确认。',
  'Choose the provider where you saved your passkey and confirm your identity to use it again.':
    '选择原先保存通行密钥的验证器或密码管理器，再验证身份。',
  Name: '名字',
  Username: '用户名',
  Bio: '简介',
  'Letters, digits and underscores.': '字母、数字和下划线。',
  Phone: '手机',
  'Profile updated': '资料已更新',
  Save: '保存',
  'This community client keeps profile edits in memory for the MVP.':
    'MVP 中社区客户端把资料修改保存在内存里。',

  // -- Notifications and sounds --------------------------------------------
  Notifications: '通知',
  Groups: '群组',
  'Mentions and replies in groups': '群组中的提及和回复',
  Channels: '频道',
  'New posts in channels you follow': '你关注的频道的新帖子',
  'In-app': '应用内',
  'Message preview': '消息预览',
  'Show message text in the chat list': '在聊天列表中显示消息内容',
  Sounds: '声音',
  'Play a sound for incoming messages': '收到消息时播放提示音',
  Advanced: '高级',
  Exceptions: '例外',
  'Per-chat notification overrides': '按会话覆盖通知规则',
  'Mute duration': '静音时长',
  'How long a muted chat stays silent': '静音会话保持静默的时长',
  '8 hours': '8 小时',
  'Using the default notification rules for every chat.': '所有会话都使用默认通知规则。',
  'Mute duration is fixed in the MVP.': 'MVP 中静音时长固定。',
  'Notification preferences are local to this client in the MVP.':
    'MVP 中通知偏好仅保存在当前客户端。',

  // -- Privacy and security -------------------------------------------------
  'Who can see my information': '谁可以看到我的信息',
  'Last seen': '最后上线时间',
  'Share your last visit time with members': '向成员分享你的最后上线时间',
  'Profile photo': '头像',
  'Show your avatar to other users': '向其他用户展示你的头像',
  'Group invites': '群组邀请',
  'Allow members to add you to groups': '允许成员把你加入群组',
  'Read receipts': '已读回执',
  'Send delivery and read marks': '发送送达和已读标记',
  'Blocked users': '已拉黑用户',
  'No blocked users.': '没有被拉黑的用户。',
  Unblock: '解除',
  '{name} unblocked': '已解除对 {name} 的拉黑',
  'This session': '当前会话',
  'No session attached': '未附加会话',
  Current: '当前',
  Node: '节点',
  Subject: '主体',
  Version: '版本',
  'Visibility switches are display-only in the MVP; only blocked users are kept in state.':
    'MVP 中可见性开关仅用于展示，只有拉黑列表写入状态。',
  'The MVP shows the current DSH session only; other devices are not tracked.':
    'MVP 只展示当前 DSH 会话，不追踪其他设备。',

  // -- Language -------------------------------------------------------------
  'Display language': '显示语言',
  English: 'English',
  'Simplified Chinese': '简体中文',
  'Change the display language in DSH settings.': '可在 DSH 设置中更改显示语言。',

  // -- Data and storage -----------------------------------------------------
  Storage: '存储',
  'Used storage': '已用存储',
  'Media and files': '媒体和文件',
  '{count} of {total} messages carry media, files or voice':
    '{total} 条消息中有 {count} 条带媒体、文件或语音',
  'Voice messages': '语音消息',
  'Auto-download': '自动下载',
  'Applies to incoming media on this client.': '适用于本客户端收到的媒体。',
  Always: '总是',
  'Wi-Fi only': '仅 Wi-Fi',
  Never: '从不',
  'Save to gallery': '保存到相册',
  'Keep received photos and videos in the gallery': '把收到的图片和视频保留在相册',
  Cache: '缓存',
  'Clear cache': '清理缓存',
  'Remove cached media from this client': '清除本客户端的缓存媒体',
  'Cache cleared': '缓存已清理',
  'The MVP keeps everything in memory, so all storage counters cover this session only.':
    'MVP 把所有数据保存在内存中，存储计数只覆盖当前会话。',

  // -- Appearance -----------------------------------------------------------
  'Text size': '文字大小',
  'Chat text size': '聊天文字大小',
  'Smaller or larger message text in every chat': '调小或调大每个会话的消息文字',
  'Chat wallpaper': '聊天背景',
  Plain: '纯色',
  Dots: '圆点',
  Grid: '网格',
  'Message corners': '消息圆角',
  Default: '默认',
  Round: '圆角',
  Square: '直角',
  'Change the theme in DSH settings.': '可在 DSH 设置中更改主题。',

  // -- Chat folders ---------------------------------------------------------
  Folders: '文件夹',
  'Built-in folders cannot be renamed or deleted.': '内置文件夹不能重命名或删除。',
  '{count} chats': '{count} 个会话',
  'Built-in': '内置',
  'Delete folder': '删除文件夹',
  'Delete folder?': '删除文件夹？',
  'Folder deleted': '文件夹已删除',
  'Add folder': '添加文件夹',
  'Folders filter the chat list by kind, unread state or both.':
    '文件夹按类型、未读状态或两者筛选聊天列表。',
  'Chat folder': '聊天文件夹',
  'New folder': '新建文件夹',
  'Edit folder': '编辑文件夹',
  'Create folder': '创建文件夹',
  'Save folder': '保存文件夹',
  'Folder name': '文件夹名称',
  'Folder created': '文件夹已创建',
  'Folder updated': '文件夹已更新',
  'Built-in folders cannot be edited.': '内置文件夹不能编辑。',
  Icon: '图标',
  'Include chats': '包含会话',
  'Only unread chats': '仅未读会话',
  'A folder matches chats by kind and unread state.': '文件夹按会话类型和未读状态匹配。',

  // -- Stickers and GIFs ----------------------------------------------------
  'Sticker packs': '贴纸包',
  'No sticker packs yet': '还没有贴纸包',
  'Packs will appear here once you add one.': '添加贴纸包后会显示在这里。',
  '{count} stickers': '{count} 张贴纸',
  GIFs: 'GIF',
  'No GIFs yet': '还没有 GIF',
  'Saved GIFs will appear here.': '保存的 GIF 会显示在这里。',
  'Sticker and GIF content is provided by the community payload.':
    '贴纸和 GIF 内容由社区载荷提供。',

  // -- About ----------------------------------------------------------------
  'Commons Messenger': 'Commons 消息',
  Configured: '已配置',
  Yes: '是',
  No: '否',
  Protocol: '协议',
  'Independent nodes sign envelopes and call each other directly; there is no central service.':
    '独立节点签署信封并直接互相调用，没有中心服务。',
  License: '许可',
  'To be decided': '待定',

  // -- Creation flows -------------------------------------------------------
  'Create group': '创建群组',
  'Create channel': '创建频道',
  'Create community': '创建社区',
  Details: '详情',
  'Group name': '群组名称',
  'Channel name': '频道名称',
  'Community name': '社区名称',
  Description: '描述',
  'What is this about?': '这是关于什么的？',
  'What is this community about?': '这个社区是关于什么的？',
  '@username': '@用户名',
  'Optional in the MVP.': 'MVP 中为可选项。',
  Visibility: '可见性',
  'Public group': '公开群组',
  'Public channel': '公开频道',
  'Group created': '群组已创建',
  'Channel created': '频道已创建',
  'Community created': '社区已创建',
  '{name} created the group': '{name} 创建了群组',
  '{name} created the channel': '{name} 创建了频道',
  'Links chats under one hub': '把多个会话归入一个枢纽',
  'You become the owner; linked chats can be added from the community page.':
    '你将成为所有者；可在社区页面添加关联会话。',
  'This creation flow is unavailable.': '该创建流程不可用。',
  'This settings page is unavailable.': '该设置页不可用。',
};
