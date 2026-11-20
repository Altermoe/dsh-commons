/**
 * Chinese strings owned by the conversation screen.
 *
 * English source text stays the translation key; this fragment only carries the
 * Chinese rendering. Keys already provided by the shell fragment (for example
 * `Mute`, `Close`, `Saved Messages`, `Channel details`) are intentionally not
 * repeated here.
 * @module
 */

export const IM_CHAT_ZH: Record<string, string> = {
  // Header / chat menu
  'Chat not found': '会话不存在',
  'This conversation is no longer available.': '该会话已不存在。',
  'Contact info': '联系人信息',
  'Group info': '群组信息',
  'Search in chat': '在会话中搜索',
  'Clear history': '清空历史',
  'Clear history?': '清空历史记录？',
  'This removes every message in this chat.': '将删除此会话中的全部消息。',
  'History cleared': '历史已清空',
  'Delete chat': '删除会话',
  'Leave group': '退出群组',
  'Leave channel': '退出频道',
  'Leave community': '退出社区',
  'This chat will be removed from your list.': '该会话将从列表中移除。',
  'Select messages': '选择消息',
  'Voice call': '语音通话',
  'Voice calls are available in private chats only.': '语音通话仅在私聊中可用。',
  'This contact is not available.': '该联系人不可用。',
  'Call a member': '呼叫成员',
  'No members to call.': '没有可呼叫的成员。',
  'typing…': '正在输入…',
  Verified: '已验证',
  '{count} messages': '{count} 条消息',

  // Pinned bar / log / jump
  'Pinned message': '置顶消息',
  'Unread messages': '未读消息',
  Messages: '消息',
  'Jump to latest': '跳到最新',
  'Jump to message': '跳到原消息',
  'No messages here yet': '暂无消息',
  'Send a message to start the chat.': '发送消息开始聊天。',

  // Message actions
  'Message actions': '消息操作',
  Reply: '回复',
  Forward: '转发',
  Copy: '复制',
  Copied: '已复制',
  'Copy failed': '复制失败',
  Pin: '置顶',
  Unpin: '取消置顶',
  Pinned: '已置顶',
  Unpinned: '已取消置顶',
  Edit: '编辑',
  Delete: '删除',
  Deleted: '已删除',
  'Delete message?': '删除消息？',
  'Delete {count} messages?': '删除 {count} 条消息？',
  'This message will be deleted for you.': '此消息将从你的会话中删除。',
  'These messages will be deleted for you.': '这些消息将从你的会话中删除。',
  'Forward to…': '转发到…',
  Forwarded: '已转发',
  'No other chats to forward to.': '没有其他可转发的会话。',
  'Forwarded from {name}': '转发自 {name}',
  'React with {emoji}': '用 {emoji} 回应',
  'Reveal spoiler': '显示剧透',
  edited: '已编辑',
  Sent: '已发送',
  Delivered: '已送达',
  Read: '已读',
  '{count} views': '{count} 次浏览',
  '{count} selected': '已选择 {count} 条',

  // Content
  'Photo {index}': '图片 {index}',
  'Open video': '打开视频',
  'Play voice message': '播放语音',
  'Pause voice message': '暂停语音',
  'Play audio': '播放音频',
  'Pause audio': '暂停音频',
  'Unknown artist': '未知艺术家',
  'Open profile': '打开资料',
  'Open location': '打开位置',
  'Map preview is not available in the MVP.': 'MVP 中暂不提供地图预览。',
  'Poll unavailable': '投票不可用',
  'Poll closed': '投票已结束',
  'Anonymous poll': '匿名投票',
  'Multiple answers': '多选',
  Quiz: '测验',
  '{count} votes': '{count} 票',

  // Bot auto answer
  'Understood, {name}.': '{name}，我收到了。',
};
